import {term} from "../source-english.ts";
// Deterministic "fixed checklist, no AI" analyzer and independent test baseline.
// NEVER used inside the AI model path (per AGENT_DESIGN.md).
import { fill, type VariableName } from "../privacy/index.ts";
import { addDays, priceVisit, RULES, stockStatus, warranty, type CataloguePart, type ProposalDraft } from "../rules.ts";
import { defaults, invoiceOwner, type Settings } from "../settings.ts";
import { proposalId, signProposal } from "../sign.ts";
import type { Agency, Evidence, Line, Proposal } from "../types.ts";
import {
  CASE_BY_ID,
  DATA,
  EMAIL_BY_ID,
  INVOICE_BY_ID,
  linkedClientRefs,
  PLAN_BY_ID,
  PRICE_BY_REF,
  type SliceContract,
  type SliceEquipment,
  type SliceInvoice,
  type SliceJobSheet,
  type SlicePlan,
  type SliceVisit,
} from "./data.ts";
import { buildTemplateValues, priceVisitFromSlice } from "./gate.ts";
import { getHumanAnswersForCase } from "./memory.ts";
import { enDate, eurEn, resolveCaseEntry, translateSourceText } from "./tools.ts";
import type { AgentClaim, AgentQuestion, AgentToolRow, AgentVerdictStatus, DraftTemplateBundle, InvoiceVerdict } from "./types.ts";

const CUTOFF_DAYS = 42;
const REF_RE = /\b([A-Z]{2,12}-(?:[A-Z]{2,10}-)?\d{2,8})\b/g;

export type ChecklistAnalysis = {
  caseId: string;
  status: "complete" | "ask_human";
  verdictStatus: AgentVerdictStatus;
  verdict: string;
  contradiction: boolean;
  headline: string;
  story: string;
  claims: AgentClaim[];
  invoiceVerdicts?: InvoiceVerdict[];
  proposals: Proposal[];
  draftTemplates: DraftTemplateBundle[];
  question?: AgentQuestion;
};

function toCataloguePart(ref: string): CataloguePart | null {
  const p = PRICE_BY_REF.get(ref);
  if (!p) return null;
  const st = DATA.stock[ref];
  return {
    ref: p.ref,
    label: p.label,
    family: p.family,
    brand: p.brand,
    buyHt: p.buyHt,
    sellHt: p.sellHt,
    stock: { Gennevilliers: st?.Gennevilliers ?? 0, "Vénissieux": st?.["Vénissieux"] ?? 0 },
  };
}

function pickContract(refs: string[], equipmentId?: string | null): { contract: SliceContract | null; equipment: SliceEquipment | null } {
  const eq = equipmentId ? DATA.equipment.find((e) => e.equipement_id === equipmentId) ?? null : null;
  const cts = DATA.contracts.filter((c) => refs.includes(c.client_ref));
  if (!cts.length) return { contract: null, equipment: eq };
  const linked = eq?.contrat_id ? cts.find((c) => c.contrat_id === eq.contrat_id) : undefined;
  if (linked) return { contract: linked, equipment: eq };
  const sorted = [...cts].sort((a, b) => Number(b.statut === "actif") - Number(a.statut === "actif"));
  return { contract: sorted[0] ?? null, equipment: eq };
}

function extractParts(partsUsed: { ref: string; qty: number }[], text: string) {
  const map = new Map<string, { ref: string; label: string; qty: number; sellHt: number }>();
  for (const p of partsUsed) {
    const cat = PRICE_BY_REF.get(p.ref);
    if (!cat) continue;
    map.set(cat.ref, { ref: cat.ref, label: cat.label, qty: p.qty || 1, sellHt: cat.sellHt ?? 0 });
  }
  if (!map.size) {
    for (const m of text.matchAll(REF_RE)) {
      const cat = PRICE_BY_REF.get(m[1].toUpperCase());
      if (cat && !map.has(cat.ref)) map.set(cat.ref, { ref: cat.ref, label: cat.label, qty: 1, sellHt: cat.sellHt ?? 0 });
    }
  }
  return [...map.values()];
}

function signDraft(caseId: string, d: ProposalDraft, basis: unknown): Proposal {
  return signProposal({ id: proposalId(caseId, d.kind, { checklist: true, basis }), threadId: caseId, ...d });
}

function makeEvidence(rowId: string, returnedRows: Map<string, AgentToolRow>, fallbackFile: string, fallbackQuote: string): Evidence {
  const r = returnedRows.get(rowId);
  return { file: r?.file ?? fallbackFile, rowId, ...(r?.date ? { date: r.date } : {}), quote: r?.quote ?? r?.label ?? fallbackQuote };
}

function toEnglishProposalLines(lines: Line[]): Line[] {
  return lines.map((l) => ({
    ...l,
    label: l.label
      .replace(/^Déplacement Île-de-France/, "Travel (Paris)")
      .replace(/^Déplacement Lyon/, "Travel (Lyon)")
      .replace(/^Déplacement /, "Travel ")
      .replace(/^Main-d'œuvre \((\d+),(\d+) h\)/, "Labour ($1.$2 h)")
      .replace(/^Main-d'œuvre /, "Labour "),
    ...(l.coveredBy
      ? {
          coveredBy: l.coveredBy
            .replace(/^Contrat (\w+) : client absent, rien à facturer$/, "$1 contract: customer absent, nothing billed")
            .replace(/^Retour : déplacement jamais refacturé$/, "Return visit: travel never billed")
            .replace(/^Contrat (\w+) : déplacement inclus$/, "$1 contract: travel included")
            .replace(/^Contrat (\w+) : main-d'œuvre incluse$/, "$1 contract: labour included")
            .replace(/^Contrat (\w+) : main-d'œuvre du retour non facturée$/, "$1 contract: return labour not billed")
            .replace(/^Contrat Premium : pièces incluses$/, "Premium contract: parts included"),
        }
      : {}),
  }));
}

function claim(id: string, text: string, rowIds: string[], returnedRows: Map<string, AgentToolRow>): AgentClaim {
  const validIds = [...new Set(rowIds.filter((rid) => returnedRows.has(rid)))];
  return { id, text, rowIds: validIds, evidence: validIds.map((rid) => makeEvidence(rid, returnedRows, "brevane.db", text)) };
}

function findAlreadyDone(plan: SlicePlan, refs: string[]) {
  if (plan.type !== "revisite" || !plan.piece_attendue || !plan.intervention_origine) return null;
  const partRef = plan.piece_attendue;
  const originVisit = DATA.visits.find((v) => v.id === plan.intervention_origine);
  const originSheet = DATA.jobSheets.find((j) => j.id === plan.intervention_origine);
  const originStart = (originVisit?.startedAt ?? originSheet?.visitDate ?? "").slice(0, 10);
  if (!originStart) return null;
  for (const v of DATA.visits) {
    if (!refs.includes(v.clientRef) || v.id === plan.intervention_origine) continue;
    const vDate = (v.startedAt ?? "").slice(0, 10);
    if (!vDate || vDate < originStart || vDate >= DATA.meta.cutoff) continue;
    if (v.status !== "terminee" || v.result !== "resolu" || v.type !== "revisite") continue;
    if (v.originId && v.originId !== plan.intervention_origine) continue;
    if (plan.equipement_id && v.equipmentId && v.equipmentId !== plan.equipement_id) continue;
    if (v.partsUsed.some((p) => p.ref === partRef) || v.report.toUpperCase().includes(partRef)) {
      return {
        originId: plan.intervention_origine,
        completed: { id: v.id, file: "interventions_idf", date: vDate, siteMin: v.siteMin, tech: v.tech, text: v.report, parts: v.partsUsed },
      };
    }
  }
  for (const j of DATA.jobSheets) {
    if (!refs.includes(j.clientRef) || j.id === plan.intervention_origine) continue;
    if (!j.visitDate || j.visitDate < originStart || j.visitDate >= DATA.meta.cutoff) continue;
    if ((j.status ?? "").toLowerCase() !== "terminee" || j.result !== "resolu" || j.type !== "RETOUR") continue;
    if (j.partsUsed.some((p) => p.ref === partRef) || j.observations.toUpperCase().includes(partRef)) {
      return {
        originId: plan.intervention_origine,
        completed: { id: j.id, file: "interventions_lyon", date: j.visitDate, siteMin: j.siteMin, tech: j.techInitials, text: j.observations, parts: j.partsUsed },
      };
    }
  }
  return null;
}

export function analyzeCaseDeterministic(
  caseId: string,
  returnedRows: Map<string, AgentToolRow>,
  lang: "en" | "fr" = "en",
  settings: Settings = defaults,
  untrustedText?: string,
): ChecklistAnalysis {
  const entry = resolveCaseEntry(caseId);
  if (!entry.clientRef) {
    return {
      caseId,
      status: "complete",
      verdictStatus: "not_proven",
      verdict: "not_proven",
      contradiction: false,
      headline: untrustedText ? "Free-text message received (no Brévane customer matched)" : "Unknown case",
      story: untrustedText
        ? "No matching Brévane customer, invoice, or planned job ID was found in the free-text message."
        : `Case ${caseId} is not in the investigation slice.`,
      claims: [],
      proposals: [],
      draftTemplates: [],
    };
  }

  const c = CASE_BY_ID.get(caseId);
  const refs = linkedClientRefs(entry.clientRef);
  const agency: Agency = entry.agency ?? c?.agency ?? "Vénissieux";
  const branchName = agency === "Vénissieux" ? "Lyon" : "Paris";
  const clientName = c?.clientName ?? DATA.clients[entry.clientRef]?.name ?? entry.clientRef;
  const plan = PLAN_BY_ID.get(caseId);
  const answers = getHumanAnswersForCase(caseId);
  const answerMap = new Map(answers.map((a) => [a.questionId, a]));

  const proposals: Proposal[] = [];
  const draftTemplates: DraftTemplateBundle[] = [];
  const claims: AgentClaim[] = [];
  const invoiceVerdicts: InvoiceVerdict[] = [];
  const storyParts: string[] = [];
  let question: AgentQuestion | undefined;
  let verdict = "ok_invoice";
  let verdictStatus: AgentVerdictStatus = "nothing_wrong";

  const billingOwnerFor = (amount: number, isDispute: boolean) =>
    invoiceOwner(settings, amount, agency === "Vénissieux" && isDispute, branchName);
  const ownerDispatch = { role: "Dispatch", name: `${branchName} dispatch` };
  const ownerService = { role: "Customer care", name: `${branchName} service` };
  const ownerParts = { role: "Warehouse", name: agency };

  const addMessageProposal = (why: string, template: string, values: Partial<Record<VariableName, string>>, rowEvidence: Evidence[], basis: unknown) => {
    const filled = fill(template, values);
    if (!filled.ok) return;
    const p = signDraft(caseId, {
      kind: "customer_message",
      title: "Customer message ready (requires approval)",
      why,
      rule: RULES.already_done,
      evidence: rowEvidence,
      needsApproval: true,
      owner: ownerService,
      message: filled.text,
    }, basis);
    proposals.push(p);
    draftTemplates.push({ proposalId: p.id, template, values, filled });
  };

  // 1. Dual-SIRET mismatch check
  const siretLink = DATA.siretLinks.find((s) => refs.includes(s.idfClient) || refs.includes(s.lyonClient));
  const lyonActiveBool = /^(?:oui|yes|active|actif)$/i.test(siretLink?.lyonActive ?? "");
  const idfActiveBool = /^(?:oui|yes|active|actif)$/i.test(siretLink?.idfStatus ?? "");
  const siretMismatch = siretLink ? idfActiveBool !== lyonActiveBool : false;
  if (siretLink && (c?.category === "dual_siret" || siretMismatch)) {
    const siretRowId = refs.includes(siretLink.idfClient) ? siretLink.idfClient : siretLink.lyonClient;
    if (siretMismatch) {
      verdictStatus = "ask_human";
      verdict = "ask_human";
      storyParts.push(
        `SIRET conflict (${siretLink.siretTag}): Paris Sellsy (${siretLink.idfClient}) marks "${term(siretLink.idfStatus)}", while Lyon EBP (${siretLink.lyonClient}) marks active="${term(siretLink.lyonActive)}".`,
      );
      claims.push(claim("c-siret-mismatch", storyParts[storyParts.length - 1], [siretRowId], returnedRows));
      const qid = `${caseId}:siret:${siretLink.siretHash}`;
      const ans = answerMap.get(qid);
      if (!ans) {
        question = {
          id: qid,
          prompt: `Which status is true for ${siretLink.name} (${siretLink.siretTag}): active in Paris (${siretLink.idfClient}) or inactive in Lyon (${siretLink.lyonClient})?`,
          options: ["Active across both branches", "Closed / inactive — stop visits"],
          impact: "Unifies Sellsy & EBP status.",
        };
      } else {
        verdictStatus = "proven";
        storyParts.push(`Human answer (${ans.who} at ${ans.when}): "${ans.answer}".`);
      }
    }
  }

  // 2. Email dispute / invoice case (supports multi-invoice history like M033418 -> 411LY2474!)
  const emailObj = EMAIL_BY_ID.get(caseId);
  const invTarget: SliceInvoice | undefined = entry.invoiceId ? INVOICE_BY_ID.get(entry.invoiceId) : INVOICE_BY_ID.get(caseId);
  if (invTarget) {
    const bodyText = (untrustedText ?? emailObj?.body ?? "").toLowerCase();
    const { contract } = pickContract(refs, null);
    const serviceInvs = DATA.invoices
      .filter((i) => refs.includes(i.clientRef) && (i.nature ?? "").toUpperCase() !== "CONTRAT" && i.date >= "2025-01-01")
      .sort((a, b) => b.date.localeCompare(a.date));

    const computeExpected = (inv: SliceInvoice) => {
      const sheet: SliceJobSheet | undefined = inv.visitId ? DATA.jobSheets.find((j) => j.id === inv.visitId) : undefined;
      const visit: SliceVisit | undefined = inv.visitId ? DATA.visits.find((v) => v.id === inv.visitId) : undefined;
      const kind = sheet?.type === "RETOUR" || visit?.type === "revisite" ? "revisite" : "depannage";
      const minutes = sheet?.siteMin ?? visit?.siteMin ?? 60;
      const parts = sheet ? extractParts(sheet.partsUsed, sheet.observations) : visit ? extractParts(visit.partsUsed, visit.report) : [];
      const eqId = visit?.equipmentId ?? (sheet?.material?.startsWith("EQ-") ? sheet.material : null);
      const scopedCt = pickContract(refs, eqId).contract ?? contract;
      const expected = priceVisit({
        agency: inv.branch,
        kind,
        contract: scopedCt ? { plan: scopedCt.formule, active: scopedCt.statut === "actif" } : null,
        minutes,
        parts,
        clientAbsent: Boolean(/\babsent\b|no one there|nobody/i.test(sheet?.observations ?? "")),
      });
      const charged = inv.totalHt ?? 0;
      const delta = Math.round((charged - expected.totalHt) * 100) / 100;
      return { inv, sheet, visit, contract: scopedCt, expected, charged, delta };
    };

    const primary = computeExpected(invTarget);
    const primaryEv: Evidence[] = [
      makeEvidence(invTarget.id, returnedRows, invTarget.file, `${eurEn(primary.charged)} excl. VAT`),
      ...(primary.sheet ? [makeEvidence(primary.sheet.id, returnedRows, "interventions_lyon", translateSourceText(primary.sheet.observations))] : []),
      ...(primary.visit ? [makeEvidence(primary.visit.id, returnedRows, "interventions_idf", translateSourceText(primary.visit.report))] : []),
      ...(primary.contract ? [makeEvidence(primary.contract.contrat_id, returnedRows, "contrats_maintenance", `${primary.contract.formule} (${primary.contract.statut === "actif" ? "active" : primary.contract.statut})`)] : []),
      ...(emailObj ? [makeEvidence(emailObj.id, returnedRows, "courriels", translateSourceText(emailObj.body))] : []),
    ];

    // Check if "encore" / "again" multi-invoice pattern applies (e.g. M033418 -> 411LY2474)
    const checkMulti = Boolean(emailObj && /encore|again/i.test(bodyText)) && serviceInvs.length > 1;
    const allComputed = checkMulti ? serviceInvs.map(computeExpected) : [primary];
    const unpaidOver = allComputed.filter((x) => !x.inv.paidDate && x.delta > 0.01);
    const paidOver = allComputed.filter((x) => x.inv.paidDate && x.delta > 0.01);
    const MISUSE_RE = /usage problem|user misuse|misuse|utilisation|surcharge|overload|porte mal ferm|door (?:poorly|left|improperly|not) closed/i;
    const misuseItem = allComputed.find((x) => MISUSE_RE.test(x.sheet?.observations ?? ""));

    if (checkMulti && unpaidOver.length > 1) {
      const unpaidHt = Math.round(unpaidOver.reduce((s, x) => s + x.delta, 0) * 100) / 100;
      const unpaidTtc = Math.round(unpaidOver.reduce((s, x) => s + (x.inv.totalTtc ?? x.delta * 1.2), 0) * 100) / 100;
      const paidTtc = Math.round(paidOver.reduce((s, x) => s + (x.inv.totalTtc ?? x.delta * 1.2), 0) * 100) / 100;
      verdictStatus = misuseItem ? "ask_human" : "proven";
      verdict = "overcharged_multi";

      for (const item of allComputed) {
        const isMisuse = MISUSE_RE.test(item.sheet?.observations ?? "");
        const invV = isMisuse ? "ask_human" : item.delta > 0.01 ? "proven_wrong" : "correct";
        invoiceVerdicts.push({
          invoiceId: item.inv.id,
          verdict: invV,
          reason: isMisuse
            ? `Paid ${eurEn(item.inv.totalTtc ?? 0)} incl. VAT; visit notes customer misuse and conditions_contrats_2026.md states no misuse exclusion.`
            : `${item.inv.paidDate ? "Paid" : "Unpaid"} ${eurEn(item.inv.totalHt ?? 0)} excl. VAT while active Premium covers all visits.`,
          rowIds: [item.inv.id, ...(item.sheet ? [item.sheet.id] : []), ...(primary.contract ? [primary.contract.contrat_id] : [])].filter((id) => returnedRows.has(id)),
        });
      }

      const invIds = unpaidOver.map((x) => x.inv.id);
      const sheetIds = allComputed.map((x) => x.sheet?.id).filter(Boolean) as string[];
      const allInvIds = allComputed.map((x) => x.inv.id);
      storyParts.push(
        `Investigating "Again" on ${emailObj?.id ?? invTarget.id} uncovered ${allComputed.length} service invoices for ${clientName} under active Premium contract ${primary.contract?.contrat_id ?? ""}: ` +
        `${unpaidOver.map((x) => `${x.inv.id} (${eurEn(x.inv.totalHt ?? 0)} excl. VAT unpaid)`).join(" + ")} = ${eurEn(unpaidHt)} excl. VAT (${eurEn(unpaidTtc)} incl. VAT) to credit/cancel, plus ` +
        `${paidOver.map((x) => `${x.inv.id} (${eurEn(x.inv.totalTtc ?? 0)} incl. VAT paid)`).join(" + ")} = ${eurEn(paidTtc)} incl. VAT already paid.` +
        (misuseItem ? ` Visit ${misuseItem.sheet?.id} (${misuseItem.inv.id}) notes user misuse ("door poorly closed / overload"), which conditions_contrats_2026.md does not exclude — ask a human before refunding.` : ""),
      );
      claims.push(claim(
        "c-multi-overcharge",
        storyParts[storyParts.length - 1],
        [...allInvIds, ...sheetIds, ...(primary.contract ? [primary.contract.contrat_id] : []), ...(emailObj ? [emailObj.id] : [])],
        returnedRows,
      ));

      const multiEv: Evidence[] = [
        ...unpaidOver.map((x) => makeEvidence(x.inv.id, returnedRows, x.inv.file, `${eurEn(x.inv.totalHt ?? 0)} excl. VAT`)),
        ...primaryEv.filter((e) => !unpaidOver.some((x) => x.inv.id === e.rowId)),
      ];

      proposals.push(signDraft(caseId, {
        kind: "block_invoice",
        title: `Credit unpaid invoices ${invIds.join(" + ")}: ${eurEn(unpaidHt)} excl. VAT (${eurEn(unpaidTtc)} incl. VAT) & stop reminders`,
        why: `Active Premium contract ${primary.contract?.contrat_id ?? ""} covers travel, labour, and parts on all machines. Stop payment reminders.`,
        rule: RULES.invoice_block,
        evidence: multiEv,
        needsApproval: true,
        owner: billingOwnerFor(unpaidHt, true),
        lines: unpaidOver.map((x) => ({ label: `Credit ${x.inv.id} (${x.sheet?.id ?? "visit"})`, qty: 1, unitHt: x.delta, totalHt: x.delta })),
        amountHt: unpaidHt,
      }, { multiCredit: invIds, unpaidHt }));

      if (misuseItem) {
        const qid = `${caseId}:misuse:${misuseItem.sheet?.id ?? misuseItem.inv.id}`;
        const ans = answerMap.get(qid);
        if (!ans) {
          question = {
            id: qid,
            prompt: `Visit ${misuseItem.sheet?.id} (${misuseItem.inv.id}, ${eurEn(misuseItem.inv.totalTtc ?? 0)} incl. VAT paid) notes user misuse ("door poorly closed / overload"). Contract terms state no misuse exclusion. Refund paid invoices too (total ${eurEn(paidTtc)} incl. VAT) or exclude misuse?`,
            options: ["Refund all paid invoices (€515.30 incl. VAT)", "Exclude LY25-4997 misuse visit (refund €226.10 incl. VAT only)"],
            impact: "Determines final paid refund amount and adds a clear rule to Company Brain.",
          };
        } else {
          storyParts.push(`Human answer (${ans.who} at ${enDate(ans.when)}): "${ans.answer}".`);
        }
      }

      const tpl = "Hello {{contact.name}}, we reviewed your {{contract.plan}} contract ({{contract.id}}) for {{customer.name}}. We are cancelling the unpaid service invoices ({{invoice.number}}) and halting payment reminders. Best regards, {{sender.name}}.";
      addMessageProposal(
        `Reply to ${emailObj?.id ?? invTarget.id} confirming cancellation of unpaid invoices and refund check.`,
        tpl,
        buildTemplateValues(caseId, invTarget.id, unpaidHt),
        primaryEv,
        { replyMulti: invTarget.id },
      );
    } else if (primary.delta > 0.01) {
      const essentielPartial = primary.contract?.formule === "Essentiel" && /main[- ]d['’]?oeuvre|labour|labor/i.test(bodyText) && primary.sheet?.type !== "RETOUR";
      verdictStatus = "proven";
      verdict = essentielPartial ? "customer_partially_wrong" : "overcharged";
      storyParts.push(
        `Lyon EBP billed ${eurEn(primary.charged)} excl. VAT on ${invTarget.id} (${primary.sheet?.id ?? ""}), whereas 2026 rules give ${eurEn(primary.expected.totalHt)} excl. VAT (overcharged by ${eurEn(primary.delta)} excl. VAT). ` +
        (essentielPartial
          ? `Note: customer claims Essentiel covers labour — Essentiel covers travel (€69.00) only; labour (${eurEn(primary.expected.totalHt)} excl. VAT) remains billed.`
          : `Active contract ${primary.contract?.contrat_id ?? ""} (${primary.contract?.formule ?? ""}) applies.`),
      );
      claims.push(claim("c-overcharge", storyParts[storyParts.length - 1], [invTarget.id, ...(primary.sheet ? [primary.sheet.id] : []), ...(primary.contract ? [primary.contract.contrat_id] : []), ...(emailObj ? [emailObj.id] : [])], returnedRows));

      proposals.push(signDraft(caseId, {
        kind: "block_invoice",
        title: `Credit ${invTarget.id}: -${eurEn(primary.delta)} excl. VAT (due ${eurEn(primary.expected.totalHt)} excl. VAT instead of ${eurEn(primary.charged)} excl. VAT)`,
        why: `Overcharged ${eurEn(primary.delta)} excl. VAT.`,
        rule: RULES.invoice_block,
        evidence: primaryEv,
        needsApproval: true,
        owner: billingOwnerFor(primary.delta, true),
        lines: [{ label: `Credit ${invTarget.id} overcharge`, qty: 1, unitHt: primary.delta, totalHt: primary.delta }],
        amountHt: primary.delta,
      }, { credit: invTarget.id, delta: primary.delta }));

      const tpl = essentielPartial
        ? "Hello {{contact.name}}, regarding invoice {{invoice.number}} ({{customer.name}}), your {{contract.plan}} contract ({{contract.id}}) covers travel (credit of {{refund.amount}}), while labour remains billable on an initial visit. Best regards, {{sender.name}}."
        : "Hello {{contact.name}}, we checked invoice {{invoice.number}} ({{customer.name}}) against your {{contract.plan}} contract ({{contract.id}}) and prepared a credit of {{refund.amount}}. Best regards, {{sender.name}}.";
      addMessageProposal(
        `Reply to dispute on ${invTarget.id}.`,
        tpl,
        buildTemplateValues(caseId, invTarget.id, primary.delta),
        primaryEv,
        { reply: invTarget.id, delta: primary.delta },
      );
    } else if (primary.delta < -0.01) {
      const shortfall = Math.round(-primary.delta * 100) / 100;
      verdictStatus = "proven";
      verdict = "customer_wrong_undercharged";
      storyParts.push(
        `Customer claim rejected: ${invTarget.id} charged ${eurEn(primary.charged)} excl. VAT, while ${primary.sheet?.id ?? "visit"} shows due total is ${eurEn(primary.expected.totalHt)} excl. VAT (omitted part; undercharged by ${eurEn(shortfall)} excl. VAT).`,
      );
      claims.push(claim("c-undercharged", storyParts[storyParts.length - 1], [invTarget.id, ...(primary.sheet ? [primary.sheet.id] : []), ...(primary.contract ? [primary.contract.contrat_id] : []), ...(emailObj ? [emailObj.id] : [])], returnedRows));

      proposals.push(signDraft(caseId, {
        kind: "draft_invoice",
        title: `Supplemental invoice for ${invTarget.id}: +${eurEn(shortfall)} excl. VAT`,
        why: `Undercharged by ${eurEn(shortfall)} excl. VAT (part in technician observations not billed on ${invTarget.id}).`,
        rule: primary.contract ? RULES.invoice_block : RULES.invoice,
        evidence: primaryEv,
        needsApproval: true,
        owner: billingOwnerFor(shortfall, false),
        lines: toEnglishProposalLines(primary.expected.lines),
        amountHt: shortfall,
      }, { undercharged: invTarget.id, shortfall }));
    } else {
      verdictStatus = "nothing_wrong";
      verdict = "ok_invoice";
      storyParts.push(`Verified ${invTarget.id} (${eurEn(primary.charged)} excl. VAT): matches 2026 rate card and contract rules (${eurEn(primary.expected.totalHt)} excl. VAT due).`);
      claims.push(claim("c-invoice-ok", storyParts[storyParts.length - 1], [invTarget.id, ...(primary.sheet ? [primary.sheet.id] : []), ...(primary.visit ? [primary.visit.id] : []), ...(primary.contract ? [primary.contract.contrat_id] : [])], returnedRows));
    }
  }

  // 3. Planned job analysis (returns + double-booked + clean)
  if (plan) {
    const already = findAlreadyDone(plan, refs);
    const { contract, equipment } = pickContract(refs, plan.equipement_id);
    const clashes = DATA.plans.filter(
      (p) => p.planif_id !== plan.planif_id && p.technicien === plan.technicien && p.date_prevue === plan.date_prevue && p.creneau_prevu === plan.creneau_prevu,
    );

    if (already) {
      const comp = already.completed;
      const existingInv = DATA.invoices.find((i) => i.visitId === comp.id);
      const missedCalls = DATA.calls.filter((ca) => refs.includes(ca.clientRef) && !ca.answered && ca.at >= comp.date);
      const partObj = plan.piece_attendue ? PRICE_BY_REF.get(plan.piece_attendue) : undefined;
      const catPart = plan.piece_attendue ? toCataloguePart(plan.piece_attendue) : null;

      verdictStatus = "proven";
      verdict = existingInv ? "already_done_billed" : "already_done_unbilled";

      storyParts.push(
        `Contradiction detected for ${plan.planif_id}: ${clientName} (${plan.client_ref}) has a return visit scheduled on ${enDate(plan.date_prevue)} for ${plan.piece_attendue ?? "part"}, ` +
        `yet ${comp.file === "interventions_lyon" ? "Lyon paper sheet" : "Paris report"} ${comp.id} proves it was already completed and resolved on ${enDate(comp.date)}. ` +
        (existingInv
          ? `Already invoiced on ${existingInv.id} (${eurEn(existingInv.totalHt ?? 0)} excl. VAT).`
          : `There is no invoice yet in the export for ${comp.id} (6-week accounting cut-off: ${enDate(addDays(comp.date, CUTOFF_DAYS))}).`) +
        (missedCalls.length ? ` Unanswered call on ${enDate(missedCalls[0].at)} (${missedCalls[0].waitSec} s wait).` : ""),
      );
      claims.push(claim("c-already-done", `Origin ${already.originId} led to completed visit ${comp.id} on ${enDate(comp.date)}.`, [plan.planif_id, already.originId, comp.id], returnedRows));
      if (existingInv) {
        claims.push(claim("c-invoiced", `Already invoiced on ${existingInv.id} (${eurEn(existingInv.totalHt ?? 0)} excl. VAT).`, [comp.id, existingInv.id], returnedRows));
      } else {
        claims.push(claim("c-no-invoice-yet", `No invoice yet in the export for ${comp.id}; 6-week cut-off is ${enDate(addDays(comp.date, CUTOFF_DAYS))}.`, [comp.id, "conditions_contrats_2026.md", ...(partObj ? [partObj.ref] : []), ...(contract ? [contract.contrat_id] : [])], returnedRows));
      }
      if (missedCalls.length) {
        claims.push(claim("c-missed-call", `Unanswered call at ${enDate(missedCalls[0].at)} (${missedCalls[0].waitSec} s wait).`, [missedCalls[0].id], returnedRows));
      }

      const evDone: Evidence[] = [
        makeEvidence(already.originId, returnedRows, comp.file, "Origin visit"),
        makeEvidence(comp.id, returnedRows, comp.file, translateSourceText(comp.text)),
        ...(existingInv ? [makeEvidence(existingInv.id, returnedRows, existingInv.file, `${eurEn(existingInv.totalHt ?? 0)} excl. VAT`)] : []),
      ];

      proposals.push(signDraft(caseId, {
        kind: "cancel_visit",
        title: `Confirm & cancel duplicate return ${plan.planif_id}`,
        why: `${partObj?.label ?? plan.piece_attendue ?? "Part"} was already fitted on ${enDate(comp.date)} (${comp.id}). Confirm with customer before cancelling.`,
        rule: RULES.already_done,
        evidence: evDone,
        needsApproval: true,
        owner: ownerDispatch,
      }, { cancel: plan.planif_id, done: comp.id }));

      if (!existingInv) {
        const priced = priceVisitFromSlice(comp.id, refs);
        const totalHt = priced ? priced.price.totalHt : 0;
        const lines = priced ? toEnglishProposalLines(priced.price.lines) : [];
        const deadline = enDate(addDays(comp.date, CUTOFF_DAYS));
        proposals.push(signDraft(caseId, {
          kind: "draft_invoice",
          title: `Draft invoice for ${comp.id}: ${eurEn(totalHt)} excl. VAT (cut-off ${deadline})`,
          why: `No invoice yet in the export for ${comp.id}. Cut-off: ${deadline}.`,
          rule: contract ? RULES.invoice_block : RULES.invoice,
          evidence: evDone,
          needsApproval: true,
          owner: billingOwnerFor(totalHt, false),
          lines,
          amountHt: totalHt,
        }, { draftInv: comp.id, totalHt }));
      }

      const tpl = missedCalls.length
        ? "Hello {{contact.name}}, we saw your unanswered call for {{customer.name}} and sincerely apologise. Our records confirm the repair is complete; please confirm everything is working properly so we can cancel the follow-up visit. Best regards, {{sender.name}}."
        : "Hello {{contact.name}}, our technician was scheduled to return for {{customer.name}}, but our records show the repair is already complete. Could you confirm everything is working so we can cancel that visit? Best regards, {{sender.name}}.";
      addMessageProposal(
        missedCalls.length ? `Prepare apology callback for ${enDate(missedCalls[0].at)} and confirm cancellation.` : `Confirm repair works before cancelling ${plan.planif_id}.`,
        tpl,
        buildTemplateValues(caseId),
        evDone,
        { msg: plan.planif_id },
      );

      const commIso = equipment?.date_mise_en_service && /^\d{4}-\d{2}-\d{2}$/.test(equipment.date_mise_en_service) ? equipment.date_mise_en_service : null;
      if (catPart && equipment?.marque && commIso) {
        const w = warranty(catPart, equipment.marque, commIso, comp.date);
        if (w.eligible) {
          proposals.push(signDraft(caseId, {
            kind: "warranty_claim",
            title: `File ${equipment.marque} warranty claim: ${eurEn(w.amountHt)} excl. VAT`,
            why: `Eligible under ${equipment.marque} warranty until ${enDate(w.until)}.`,
            rule: RULES.warranty,
            evidence: [makeEvidence(equipment.equipement_id, returnedRows, "parc_equipements", commIso)],
            needsApproval: true,
            owner: { role: "Purchasing", name: "Warranty desk" },
            amountHt: w.amountHt,
          }, { warranty: comp.id }));
        }
      }

      if (comp.file === "interventions_lyon" && comp.tech) {
        const matchingTechs = DATA.staff.filter((s) => s.initials.toUpperCase() === comp.tech!.toUpperCase() && s.site === "Vénissieux");
        if (matchingTechs.length > 1) {
          const qid = `${caseId}:initials:${comp.tech}`;
          const ans = answerMap.get(qid);
          if (!ans) {
            question = {
              id: qid,
              prompt: `Lyon sheet ${comp.id} is signed "${comp.tech}", shared by ${matchingTechs.map((t) => `${t.id} ${t.name}`).join(" and ")}. Who performed the job?`,
              options: matchingTechs.map((t) => `${t.id} ${t.name} (${t.role})`),
              impact: "Resolves technician attribution.",
            };
          } else {
            storyParts.push(`Human answer (${ans.who} at ${ans.when}): "${ans.answer}".`);
          }
        }
      }
    } else {
      if (clashes.length) {
        verdictStatus = "proven";
        verdict = "already_done_double_booked";
        storyParts.push(`Double-booking: technician ${plan.technicien} has ${clashes.length + 1} jobs on ${plan.date_prevue} ${plan.creneau_prevu}.`);
        claims.push(claim("c-clash", storyParts[storyParts.length - 1], [plan.planif_id, ...clashes.map((x) => x.planif_id)], returnedRows));
        proposals.push(signDraft(caseId, {
          kind: "cancel_visit",
          title: `Resolve slot clash on ${plan.date_prevue} ${plan.creneau_prevu}`,
          why: `Overlapping jobs in same slot.`,
          rule: RULES.already_done,
          evidence: clashes.map((x) => makeEvidence(x.planif_id, returnedRows, "interventions_planifiees", x.creneau_prevu)),
          needsApproval: true,
          owner: ownerDispatch,
        }, { clash: plan.planif_id }));
      }
      if (plan.statut === "en_attente_piece" && plan.piece_attendue) {
        const cat = toCataloguePart(plan.piece_attendue);
        const vanQty = DATA.vans[plan.technicien]?.[plan.piece_attendue] ?? 0;
        if (cat) {
          const st = stockStatus(cat, plan.agence, vanQty);
          const otherAgency: Agency = plan.agence === "Gennevilliers" ? "Vénissieux" : "Gennevilliers";
          if (st === "local" || st === "other_agency") {
            verdictStatus = "proven";
            if (!clashes.length) verdict = "stock_contradiction";
            storyParts.push(
              st === "local"
                ? `Stock contradiction: ${plan.planif_id} waits for ${cat.ref}, yet ${cat.stock[plan.agence]} unit(s) are in ${plan.agence} warehouse.`
                : `Cross-branch stock: 0 in ${plan.agence}, while ${otherAgency} holds ${cat.stock[otherAgency]} unit(s) of ${cat.ref}.`,
            );
            claims.push(claim("c-stock", storyParts[storyParts.length - 1], [plan.planif_id, cat.ref], returnedRows));
            proposals.push(signDraft(caseId, {
              kind: "order_part",
              title: st === "local" ? `Reserve ${cat.ref} in ${plan.agence}` : `Transfer ${cat.ref} from ${otherAgency}`,
              why: storyParts[storyParts.length - 1],
              rule: st === "local" ? RULES.part_on_shelf : RULES.part_missing,
              evidence: [makeEvidence(cat.ref, returnedRows, "stock_magasins", cat.ref)],
              needsApproval: true,
              owner: ownerParts,
            }, { stock: plan.planif_id, part: cat.ref }));
          }
        }
      }
      if (!proposals.length && !question) {
        verdictStatus = "nothing_wrong";
        verdict = "ok_keep_visit";
        storyParts.push(`Verified ${plan.planif_id} (${clientName}): keep scheduled visit.`);
        claims.push(claim("c-clean-plan", storyParts[storyParts.length - 1], [plan.planif_id, ...(plan.equipement_id ? [plan.equipement_id] : []), ...(plan.intervention_origine ? [plan.intervention_origine] : [])], returnedRows));
      }
    }
  }

  const contradiction = proposals.length > 0 || verdictStatus === "ask_human" || verdictStatus === "proven";
  const headline = !contradiction
    ? `Clean — no contradiction on ${caseId}`
    : `${proposals.length} signed action(s) prepared for ${clientName}`;

  void lang;
  return {
    caseId,
    status: question ? "ask_human" : "complete",
    verdictStatus,
    verdict,
    contradiction,
    headline,
    story: storyParts.join(" "),
    claims: claims.filter((cl) => cl.rowIds.length > 0),
    ...(invoiceVerdicts.length ? { invoiceVerdicts } : {}),
    proposals,
    draftTemplates,
    ...(question ? { question } : {}),
  };
}
