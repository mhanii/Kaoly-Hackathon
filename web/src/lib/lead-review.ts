import mail from "../brevane/dispute.json" with { type: "json" };
import type {
  InvestigateResultEvent,
  InvestigateStepEvent,
  Proposal,
} from "./types.ts";
import { proposalId, signProposal } from "./sign.ts";

// Keep the checklist concise. Never edit or supplement a model result.
const focus = mail.invoices[0];
const note = mail.sheets.find((s) => s.observation);
const ct = mail.coverage;
export const questionId = `${mail.id}:misuse:${note?.id}`;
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
  _lang: "en" | "fr",
  choice = -1,
) {
  const ids = new Set(steps.flatMap((s) => s.rows.map((r) => r.rowId)));
  const correction = result.proposals.find(
    (p) => p.kind === "block_invoice" && p.amountHt !== undefined,
  );
  const reply = result.proposals.find((p) => p.kind === "customer_message");
  if (
    result.mode !== "checklist" ||
    result.verdict !== "overcharged_multi" ||
    result.caseId !== mail.id ||
    !ids.has(focus.id) ||
    !ids.has(ct.id) ||
    !correction ||
    !reply ||
    !note ||
    ct.plan !== "Premium" ||
    ct.status !== "actif" ||
    ct.covered !== ct.machines ||
    mail.sheets.some((s) => s.date < ct.start || s.status !== "TERMINEE") ||
    !mail.invoices.every((i) => ids.has(i.id) && ids.has(i.sheet))
  )
    return result;

  const t = (_fr: string, en: string) => en;
  const money = new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: "EUR",
  }).format;
  const sum = (paid: boolean) =>
    mail.invoices
      .filter((i) => !!i.paid === paid)
      .reduce((n, i) => n + Math.round(i.gross * 100), 0) / 100;
  const evidence =
    result.claims.find((c) => c.id === "c-multi-overcharge")?.evidence ??
    correction.evidence;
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
    options: options.en,
    ...(choice >= 0 ? { answered: options.en[choice] } : {}),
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
                "Préparer un avoir sur les deux impayés",
                "Prepare a credit for both unpaid invoices",
              ),
              why: t(
                `Déplacement, main-d’œuvre et pièces couverts par ${ct.id}.`,
                `${ct.id} covers travel, labour and parts.`,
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
              why: story + " " + options.en[choice] + ` · ${note.id}.`,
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
                "Details are filled in after approval.",
              ),
              message:
                "Hello {{customer.name}},\n\nYou were right. Your {{contract.plan}} contract covers travel. We’re correcting invoice {{invoice.number}} and reviewing the other visits you were billed for. We’re sorry for the mistake.\n\nAccounting · {{company.name}}",
            },
            "reply",
          ),
        ];
  return {
    ...result,
    contradiction: true,
    // This checklist path requires all four invoices, job sheets and the full-fleet contract above.
    invoiceVerdicts:
      result.invoiceVerdicts ??
      mail.invoices.map((i) => ({
        invoiceId: i.id,
        verdict:
          i.sheet === note.id && choice !== 0
            ? ("ask_human" as const)
            : ("proven_wrong" as const),
        reason:
          i.sheet === note.id
            ? choice === 0
              ? "The reviewer confirmed that Premium applies to this visit."
              : "The sheet mentions a usage problem. The contract lists no such exclusion. Review the charge before a refund."
            : "Premium covers the visit, including travel, labour and parts.",
        rowIds: [i.id, i.sheet, ct.id],
      })),
    headline,
    story,
    proposals,
    question,
    status: choice < 0 ? ("ask_human" as const) : ("complete" as const),
    verdictStatus: choice < 0 ? ("ask_human" as const) : ("proven" as const),
    draftTemplates: [],
  };
}
