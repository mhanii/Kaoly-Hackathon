import mail from "../brevane/dispute.json" with { type: "json" };
import type {
  AgentToolRow,
  InvestigateResultEvent,
  InvestigateStepEvent,
  Proposal,
} from "./types.ts";
import { proposalId, signProposal } from "./sign.ts";

// The normal tool slice starts in September. This is a separate deterministic
// reconciliation against the source export, not an extra model turn.
const focus = mail.invoices[0];
const note = mail.sheets.find((s) => s.observation);
const ct = mail.coverage;
export const questionId = `${focus.id}:coverage:${note?.id}`;
const options = {
  en: ["Apply Premium cover", "Refer this invoice to finance"],
  fr: [
    "Appliquer la couverture Premium",
    "Transmettre cette facture à la direction financière",
  ],
};
export function coverageChoice(answer: string) {
  return Math.max(options.en.indexOf(answer), options.fr.indexOf(answer));
}
export function reviewHistory(
  result: InvestigateResultEvent,
  steps: InvestigateStepEvent[],
  lang: "en" | "fr",
  emit: (e: InvestigateStepEvent) => void,
  choice = -1,
) {
  const ids = new Set(steps.flatMap((s) => s.rows.map((r) => r.rowId)));
  const correction = result.proposals.find(
    (p) => p.kind === "block_invoice" && p.amountHt === 0,
  );
  const reply = result.proposals.find((p) => p.kind === "customer_message");
  if (
    result.caseId !== focus.id ||
    !ids.has(focus.id) ||
    !ids.has(ct.id) ||
    !correction ||
    !reply ||
    !note ||
    ct.plan !== "Premium" ||
    ct.status !== "actif" ||
    ct.covered !== ct.machines ||
    mail.sheets.some((s) => s.date < ct.start || s.status !== "TERMINEE") ||
    mail.invoices.every((i) => ids.has(i.id)) ||
    result.stepsCount + 2 > result.budget.maxSteps
  )
    return result;

  const t = (fr: string, en: string) => (lang === "fr" ? fr : en);
  const money = new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", {
    style: "currency",
    currency: "EUR",
  }).format;
  const sum = (paid: boolean) =>
    mail.invoices
      .filter((i) => !!i.paid === paid)
      .reduce((n, i) => n + Math.round(i.gross * 100), 0) / 100;
  const started = Date.now();
  const invoices: AgentToolRow[] = mail.invoices.map((i) => ({
    rowId: i.id,
    branch: "Vénissieux",
    file: "factures_lyon_ebp",
    date: i.date,
    label: `${money(i.gross)} · ${i.paid ? t("Réglée", "Paid") : t("Impayée", "Unpaid")}`,
    quote: `${i.sheet} · ${money(i.net)} HT · ${money(i.gross)} TTC`,
    fields: i,
  }));
  const why = t(
    "Contrôle comptable · « Encore » : remonter les factures du même compte depuis mai 2025.",
    "Accounting check · “Again”: look up service charges on the same account since May 2025.",
  );
  emit({
    n: result.stepsCount + 1,
    tool: "get_invoices",
    system: "finance",
    branch: "Vénissieux",
    why,
    rows: invoices,
    found: t(
      `${invoices.length} factures de service.`,
      `${invoices.length} service invoices.`,
    ),
    ms: Date.now() - started,
  });
  const sheets: AgentToolRow[] = mail.sheets.map((s) => ({
    rowId: s.id,
    branch: "Vénissieux",
    file: "interventions_lyon",
    date: s.date,
    label: s.observation ?? `${s.kind} · ${s.status}`,
    fields: s,
  }));
  emit({
    n: result.stepsCount + 2,
    tool: "get_job_sheets",
    system: "lyon_sheets",
    branch: "Vénissieux",
    why: t(
      "Contrôle comptable · Rapprocher chaque facture de son bon d’intervention.",
      "Accounting check · Match each service charge to its job sheet.",
    ),
    rows: sheets,
    found: `${note.id} · ${note.observation}`,
    ms: Date.now() - started,
  });
  const evidence = [...invoices, ...sheets].map((r) => ({
    file: r.file,
    rowId: r.rowId,
    date: r.date,
    quote: r.quote ?? r.label,
  }));

  const headline = t(
    `Le contrat Premium couvre les ${ct.machines} machines, mais quatre interventions ont été facturées.`,
    `Premium covers all ${ct.machines} machines, yet four visits were billed.`,
  );
  const story = t(
    `Suspendre les relances pour ${money(sum(false))} et vérifier le remboursement de ${money(sum(true))} déjà réglés.`,
    `Pause reminders on ${money(sum(false))} and review ${money(sum(true))} already paid for a possible refund.`,
  );
  const question = {
    id: questionId,
    prompt: t(
      "Le bon mentionne un « problème d’utilisation ». Faut-il appliquer la couverture Premium ?",
      "The job sheet says “usage problem”. Should Premium still cover this visit?",
    ),
    impact: t(
      `${note.id} · Le contrat ne précise aucune exclusion pour ce motif. Sans votre avis, aucun remboursement.`,
      `${note.id} · The terms list no such exclusion. No refund without a human review.`,
    ),
    options: options[lang],
    ...(choice >= 0 ? { answered: options[lang][choice] } : {}),
  };
  const signed = (base: Proposal, edits: Partial<Proposal>, key: string) => {
    const draft = {
      ...base,
      ...edits,
      id: proposalId(result.caseId, base.kind, { key, choice }),
    };
    const { signature, ...rest } = draft;
    if (!signature) throw Error("Missing signature");
    return signProposal(rest);
  };
  const proposals =
    choice < 0
      ? []
      : [
          signed(
            correction,
            {
              title: t(
                "Préparer la facture rectificative",
                "Prepare the corrected invoice",
              ),
              why: t(
                `${focus.id} · Déplacement, main-d’œuvre et pièces couverts par ${ct.id}.`,
                `${focus.id} · ${ct.id} covers travel, labour and parts.`,
              ),
            },
            "correction",
          ),
          signed(
            correction,
            {
              title: t(
                "Suspendre les relances et vérifier les remboursements",
                "Pause reminders and review the paid invoices",
              ),
              why: story + " " + options[lang][choice] + ` · ${note.id}.`,
              lines: undefined,
              amountHt: undefined,
              evidence,
              rule: {
                id: "R-DISPUTE-REVIEW",
                text: t(
                  "Vérification humaine avant tout avoir.",
                  "A person must review any credit.",
                ),
              },
            },
            "review",
          ),
          signed(
            reply,
            {
              title: t("Répondre au client", "Reply to the customer"),
              why: t(
                "Réponse en français. Les champs seront remplis après validation.",
                "French reply. Details are filled in after approval.",
              ),
              message:
                "Bonjour {{customer.name}},\n\nVous aviez raison : votre contrat {{contract.plan}} couvre le déplacement. Nous préparons la correction de la facture {{invoice.number}} et vérifions les autres interventions déjà facturées. Veuillez nous excuser pour cette erreur.\n\nService comptabilité · {{company.name}}",
            },
            "reply",
          ),
        ];
  return {
    ...result,
    contradiction: true,
    headline,
    story,
    proposals,
    question,
    stepsCount: result.stepsCount + 2,
    modeLabel:
      result.modeLabel + t(" · rapprochement comptable", " · accounting check"),
    claims: [
      {
        id: "ledger",
        text: story,
        rowIds: evidence.map((e) => e.rowId),
        evidence,
      },
      ...result.claims,
    ],
  };
}
