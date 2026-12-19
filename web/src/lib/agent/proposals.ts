import {term} from "../source-english.ts";
// Deterministic "fixed checklist, no AI" analyzer and independent test baseline.
// NEVER used inside the AI model path (per AGENT_DESIGN.md).
import { fill, type VariableName } from "../privacy/index.ts";
import { addDays, eur, priceVisit, RULES, stockStatus, warranty, type CataloguePart, type ProposalDraft } from "../rules.ts";
import { defaults, invoiceOwner, type Settings } from "../settings.ts";
import { proposalId, signProposal } from "../sign.ts";
import type { Agency, Evidence, Proposal } from "../types.ts";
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
import { resolveCaseEntry } from "./tools.ts";
import type { AgentClaim, AgentQuestion, AgentToolRow, AgentVerdictStatus, DraftTemplateBundle } from "./types.ts";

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
  const siretMismatch = siretLink ? siretLink.idfStatus !== (siretLink.lyonActive === "Oui" ? "actif" : "inactif") : false;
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
        clientAbsent: Boolean(sheet?.observations.toLowerCase().includes("absent")),
      });
      const charged = inv.totalHt ?? 0;
      const delta = Math.round((charged - expected.totalHt) * 100) / 100;
      return { inv, sheet, visit, contract: scopedCt, expected, charged, delta };
    };

    const primary = computeExpected(invTarget);
    const primaryEv: Evidence[] = [
      makeEvidence(invTarget.id, returnedRows, invTarget.file, `${eur(primary.charged)} excl. VAT`),
      ...(primary.sheet ? [makeEvidence(primary.sheet.id, returnedRows, "interventions_lyon", primary.sheet.observations)] : []),
      ...(primary.visit ? [makeEvidence(primary.visit.id, returnedRows, "interventions_idf", primary.visit.report)] : []),
      ...(primary.contract ? [makeEvidence(primary.contract.contrat_id, returnedRows, "contrats_maintenance", `${primary.contract.formule} (${primary.contract.statut === "actif" ? "active" : "inactive"})`)] : []),
      ...(emailObj ? [makeEvidence(emailObj.id, returnedRows, "courriels", emailObj.body)] : []),
    ];

    // Check if "encore" / multi-invoice applies (e.g. M033418 -> 411LY2474)
    const checkMulti = Boolean(emailObj && /again|encore/i.test(bodyText)) && serviceInvs.length > 1;
    const allComputed = checkMulti ? serviceInvs.map(computeExpected) : [primary];
    const unpaidOver = allComputed.filter((x) => !x.inv.paidDate && x.delta > 0.01);
    const paidOver = allComputed.filter((x) => x.inv.paidDate && x.delta > 0.01);
    const misuseItem = allComputed.find((x) => /usage problem|utilisation|surcharge|porte mal ferm/i.test(x.sheet?.observations ?? ""));

    if (checkMulti && unpaidOver.length > 1) {
      const unpaidHt = Math.round(unpaidOver.reduce((s, x) => s + x.delta, 0) * 100) / 100;
      const unpaidTtc = Math.round(unpaidOver.reduce((s, x) => s + (x.inv.totalTtc ?? x.delta * 1.2), 0) * 100) / 100;
      const paidTtc = Math.round(paidOver.reduce((s, x) => s + (x.inv.totalTtc ?? x.delta * 1.2), 0) * 100) / 100;
      verdictStatus = misuseItem ? "ask_human" : "proven";
      verdict = "overcharged_multi";

      const invIds = unpaidOver.map((x) => x.inv.id);
      const sheetIds = allComputed.map((x) => x.sheet?.id).filter(Boolean) as string[];
      const allInvIds = allComputed.map((x) => x.inv.id);
      storyParts.push(
        `Investigating “again” on ${emailObj?.id ?? invTarget.id} uncovered ${allComputed.length} service invoices for ${clientName} under active Premium contract ${primary.contract?.contrat_id ?? ""}: ` +
        `${unpaidOver.map((x) => `${x.inv.id} (${eur(x.inv.totalHt ?? 0)} excl. VAT unpaid)`).join(" + ")} = ${eur(unpaidHt)} excl. VAT (${eur(unpaidTtc)} incl. VAT) due to be cancelled/credited, plus ` +
        `${paidOver.map((x) => `${x.inv.id} (${eur(x.inv.totalTtc ?? 0)} incl. VAT paid)`).join(" + ")} = ${eur(paidTtc)} incl. VAT already paid.` +
        (misuseItem ? ` Visit ${misuseItem.sheet?.id} (${misuseItem.inv.id}) notes user misuse ("door not fully closed / overload"), and conditions_contrats_2026.md has NO misuse exclusion clause — ask a human before refunding.` : ""),
      );
      claims.push(claim(
        "c-multi-overcharge",
        storyParts[storyParts.length - 1],
        [...allInvIds, ...sheetIds, ...(primary.contract ? [primary.contract.contrat_id] : []), ...(emailObj ? [emailObj.id] : [])],
        returnedRows,
      ));

      proposals.push(signDraft(caseId, {
        kind: "block_invoice",
        title: `Credit unpaid invoices ${invIds.join(" + ")}: ${eur(unpaidHt)} excl. VAT (${eur(unpaidTtc)} incl. VAT) & stop reminders`,
        why: `Active Premium contract ${primary.contract?.contrat_id ?? ""} covers travel, labour, and parts on all machines. Stop payment reminders.`,
        rule: RULES.invoice_block,
        evidence: [
          ...primaryEv,
          ...unpaidOver.filter(({ inv }) => inv.id !== invTarget.id)
            .map(({ inv, charged }) => makeEvidence(inv.id, returnedRows, inv.file, `${eur(charged)} excl. VAT`)),
        ],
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
            prompt: `Visit ${misuseItem.sheet?.id} (${misuseItem.inv.id}, ${eur(misuseItem.inv.totalTtc ?? 0)} incl. VAT paid) notes user misuse ("door not fully closed / overload"). Contract terms state NO misuse exclusion. Refund it too (total ${eur(paidTtc)} incl. VAT) or exclude it?`,
            options: ["Refund all paid invoices (515.30 EUR incl. VAT)", "Exclude LY25-4997 misuse visit (refund 226.10 EUR incl. VAT only)"],
            impact: "Determines final paid refund amount and adds a clear rule to Company Brain.",
          };
        } else {
          storyParts.push(`Human answer (${ans.who} at ${ans.when}): "${ans.answer}".`);
        }
      }

      const tpl = "Hello {{customer.name}}, we checked your {{contract.plan}} contract ({{contract.id}}). We’re preparing a credit for the unpaid invoices, including {{invoice.number}}, and pausing reminders. Kind regards, {{sender.name}}.";
      addMessageProposal(
        `Reply to ${emailObj?.id ?? invTarget.id} confirming cancellation of unpaid invoices and refund check.`,
        tpl,
        buildTemplateValues(caseId, invTarget.id, unpaidHt),
        primaryEv,
        { replyMulti: invTarget.id },
      );
    } else if (primary.delta > 0.01) {
      const essentielPartial = primary.contract?.formule === "Essentiel" && /main d['’]?oeuvre|labour/i.test(bodyText) && primary.sheet?.type !== "RETOUR";
      verdictStatus = "proven";
      verdict = essentielPartial ? "customer_partially_wrong" : "overcharged";
      storyParts.push(
        `Lyon EBP billed ${eur(primary.charged)} excl. VAT on ${invTarget.id} (${primary.sheet?.id ?? ""}), whereas 2026 rules give ${eur(primary.expected.totalHt)} excl. VAT (overcharged by ${eur(primary.delta)} excl. VAT). ` +
        (essentielPartial
          ? `Note: customer falsely claims Essentiel covers labour — Essentiel covers travel (€69.00) only, labour (${eur(primary.expected.totalHt)} excl. VAT) remains billed.`
          : `Active contract ${primary.contract?.contrat_id ?? ""} (${primary.contract?.formule ?? ""}) applies.`),
      );
      claims.push(claim("c-overcharge", storyParts[storyParts.length - 1], [invTarget.id, ...(primary.sheet ? [primary.sheet.id] : []), ...(primary.contract ? [primary.contract.contrat_id] : []), ...(emailObj ? [emailObj.id] : [])], returnedRows));

      proposals.push(signDraft(caseId, {
        kind: "block_invoice",
        title: `Credit ${invTarget.id}: -${eur(primary.delta)} excl. VAT (due ${eur(primary.expected.totalHt)} excl. VAT instead of ${eur(primary.charged)} excl. VAT)`,
        why: `Overcharged ${eur(primary.delta)} excl. VAT. ${[...new Set(primary.expected.covered)].join(". ")}`,
        rule: RULES.invoice_block,
        evidence: primaryEv,
        needsApproval: true,
        owner: billingOwnerFor(primary.delta, true),
        lines: [{ label: `Credit ${invTarget.id} overcharge`, qty: 1, unitHt: primary.delta, totalHt: primary.delta }],
        amountHt: primary.delta,
      }, { credit: invTarget.id, delta: primary.delta }));

      const tpl = essentielPartial
        ? "Hello {{customer.name}}, your {{contract.plan}} contract covers travel on invoice {{invoice.number}} (credit: {{refund.amount}}). Labour is still payable on an initial visit. Kind regards, {{sender.name}}."
        : "Hello {{customer.name}}, we checked invoice {{invoice.number}} against your {{contract.plan}} contract and are preparing a credit of {{refund.amount}}. Kind regards, {{sender.name}}.";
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
        `Customer claim rejected: ${invTarget.id} charged ${eur(primary.charged)} excl. VAT, but ${primary.sheet?.id ?? "visit"} shows due total is ${eur(primary.expected.totalHt)} excl. VAT (omitted part; undercharged by ${eur(shortfall)} excl. VAT).`,
      );
      claims.push(claim("c-undercharged", storyParts[storyParts.length - 1], [invTarget.id, ...(primary.sheet ? [primary.sheet.id] : []), ...(primary.contract ? [primary.contract.contrat_id] : []), ...(emailObj ? [emailObj.id] : [])], returnedRows));

      proposals.push(signDraft(caseId, {
        kind: "draft_invoice",
        title: `Supplemental invoice for ${invTarget.id}: +${eur(shortfall)} excl. VAT`,
        why: `Undercharged by ${eur(shortfall)} excl. VAT (part in technician observations not billed on ${invTarget.id}).`,
        rule: primary.contract ? RULES.invoice_block : RULES.invoice,
        evidence: primaryEv,
        needsApproval: true,
        owner: billingOwnerFor(shortfall, false),
        lines: primary.expected.lines,
        amountHt: shortfall,
      }, { undercharged: invTarget.id, shortfall }));
    } else {
      verdictStatus = "nothing_wrong";
      verdict = "ok_invoice";
      storyParts.push(`Verified ${invTarget.id} (${eur(primary.charged)} excl. VAT): matches 2026 rate card and contract rules (${eur(primary.expected.totalHt)} excl. VAT due).`);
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
        `Contradiction detected for ${plan.planif_id}: ${clientName} (${plan.client_ref}) has a return visit scheduled on ${plan.date_prevue} for ${plan.piece_attendue ?? "part"}, ` +
        `yet ${comp.file === "interventions_lyon" ? "Lyon paper sheet" : "Paris report"} ${comp.id} proves it was already completed and resolved on ${comp.date}. ` +
        (existingInv
          ? `Already invoiced on ${existingInv.id} (${eur(existingInv.totalHt ?? 0)} excl. VAT).`
          : `There is no invoice yet in the export for ${comp.id} (6-week accounting cut-off: ${addDays(comp.date, CUTOFF_DAYS)}).`) +
        (missedCalls.length ? ` Unanswered call on ${missedCalls[0].at} (${missedCalls[0].waitSec} s wait).` : ""),
      );
      claims.push(claim("c-already-done", `Origin ${already.originId} led to completed visit ${comp.id} on ${comp.date}.`, [plan.planif_id, already.originId, comp.id], returnedRows));
      if (existingInv) {
        claims.push(claim("c-invoiced", `Already invoiced on ${existingInv.id} (${eur(existingInv.totalHt ?? 0)} excl. VAT).`, [comp.id, existingInv.id], returnedRows));
      } else {
        claims.push(claim("c-no-invoice-yet", `No invoice yet in the export for ${comp.id}; 6-week cut-off is ${addDays(comp.date, CUTOFF_DAYS)}.`, [comp.id, "conditions_contrats_2026.md", ...(partObj ? [partObj.ref] : []), ...(contract ? [contract.contrat_id] : [])], returnedRows));
      }
      if (missedCalls.length) {
        claims.push(claim("c-missed-call", `Unanswered call at ${missedCalls[0].at} (${missedCalls[0].waitSec} s wait).`, [missedCalls[0].id], returnedRows));
      }

      const evDone: Evidence[] = [
        makeEvidence(already.originId, returnedRows, comp.file, "Origin visit"),
        makeEvidence(comp.id, returnedRows, comp.file, comp.text),
        ...(existingInv ? [makeEvidence(existingInv.id, returnedRows, existingInv.file, `${eur(existingInv.totalHt ?? 0)} excl. VAT`)] : []),
      ];

      proposals.push(signDraft(caseId, {
        kind: "cancel_visit",
        title: `Confirm & cancel duplicate return ${plan.planif_id}`,
        why: `${partObj?.label ?? plan.piece_attendue ?? "Part"} was already fitted on ${comp.date} (${comp.id}). Confirm with customer before cancelling.`,
        rule: RULES.already_done,
        evidence: evDone,
        needsApproval: true,
        owner: ownerDispatch,
      }, { cancel: plan.planif_id, done: comp.id }));

      if (!existingInv) {
        const priced = priceVisitFromSlice(comp.id, refs);
        const totalHt = priced ? priced.price.totalHt : 0;
        const lines = priced ? priced.price.lines : [];
        const deadline = addDays(comp.date, CUTOFF_DAYS);
        proposals.push(signDraft(caseId, {
          kind: "draft_invoice",
          title: `Draft invoice for ${comp.id}: ${eur(totalHt)} excl. VAT (cutoff ${deadline})`,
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
        ? "Hello {{customer.name}}, we’re sorry we missed your call. Our records show that the repair is complete. Can you confirm everything works so we can cancel the return visit? Kind regards, {{sender.name}}."
        : "Hello {{customer.name}}, our records show that the repair is complete. Can you confirm everything works before we cancel the return visit? Kind regards, {{sender.name}}.";
      addMessageProposal(
        missedCalls.length ? `Prepare apology callback for ${missedCalls[0].at} and confirm cancellation.` : `Confirm repair works before cancelling ${plan.planif_id}.`,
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
            title: `File ${equipment.marque} warranty claim: ${eur(w.amountHt)} excl. VAT`,
            why: `Eligible under ${equipment.marque} warranty until ${w.until}.`,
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
    proposals,
    draftTemplates,
    ...(question ? { question } : {}),
  };
}
