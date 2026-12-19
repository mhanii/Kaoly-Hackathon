// Gate (deterministic code, NOT AI): validates row grounding, checks contract terms & rules,
// prices invoices/credits via `rules.ts`, checks `fill()` templates, and HMAC-signs approved proposals.
import {
  fill,
  isBlockedContact,
  VARIABLES,
  type FillResult,
  type VariableName,
} from "../privacy/index.ts";
import {
  addDays,
  eur,
  priceVisit,
  RULES,
  stockStatus,
  warranty,
  type CataloguePart,
  type ProposalDraft,
} from "../rules.ts";
import { invoiceOwner, defaults, type Settings } from "../settings.ts";
import { proposalId, signProposal } from "../sign.ts";
import type { Agency, Evidence, Proposal } from "../types.ts";
import {
  DATA,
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
import { resolveCaseEntry } from "./tools.ts";
import type {
  AgentToolRow,
  DraftTemplateBundle,
  GateRefusal,
  TypedModelAction,
} from "./types.ts";

const CUTOFF_DAYS = 42;
const REF_RE = /\b([A-Z]{2,12}-(?:[A-Z]{2,10}-)?\d{2,8})\b/g;

export type GateResult = {
  proposals: Proposal[];
  refused: GateRefusal[];
  draftTemplates: DraftTemplateBundle[];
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
    stock: {
      Gennevilliers: st?.Gennevilliers ?? 0,
      "Vénissieux": st?.["Vénissieux"] ?? 0,
    },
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
      if (cat && !map.has(cat.ref)) {
        map.set(cat.ref, { ref: cat.ref, label: cat.label, qty: 1, sellHt: cat.sellHt ?? 0 });
      }
    }
  }
  return [...map.values()];
}

function evidenceFromIds(rowIds: string[], returnedRows: Map<string, AgentToolRow>, fallbackQuote: string): Evidence[] {
  return rowIds.slice(0, 6).map((rowId) => {
    const r = returnedRows.get(rowId);
    return {
      file: r?.file ?? "brevane.db",
      rowId,
      ...(r?.date ? { date: r.date } : {}),
      quote: r?.quote ?? r?.label ?? fallbackQuote,
    };
  });
}

export function buildTemplateValues(
  caseId: string,
  invoiceId?: string,
  refundAmountHt?: number,
): Partial<Record<VariableName, string>> {
  const entry = resolveCaseEntry(caseId);
  const refs = entry.clientRef ? linkedClientRefs(entry.clientRef) : [];
  const meta = entry.clientRef ? DATA.clients[entry.clientRef] : undefined;
  const inv = invoiceId ? INVOICE_BY_ID.get(invoiceId) : (entry.invoiceId ? INVOICE_BY_ID.get(entry.invoiceId) : undefined);
  const { contract } = pickContract(refs, null);
  return {
    "contact.name": meta?.contact ?? "Direction",
    "customer.name": meta?.name ?? entry.clientRef ?? "Client",
    "customer.address": meta?.address ?? meta?.city ?? "",
    "invoice.number": inv?.id ?? invoiceId ?? "",
    "invoice.amount": inv?.totalHt !== null && inv?.totalHt !== undefined ? eur(inv.totalHt) + " excl. VAT" : "",
    "invoice.due_date": inv?.dueDate ?? "",
    "invoice.date": inv?.date ?? "",
    "contract.id": contract?.contrat_id ?? "",
    "contract.plan": contract?.formule ?? "",
    "refund.amount": refundAmountHt !== undefined ? eur(refundAmountHt) + " excl. VAT" : "",
    "company.name": "Brévane Froid & Cuisine",
    "sender.name": "Brévane Accounting",
    "date.today": "2026-12-01",
  };
}

function signDraft(caseId: string, d: ProposalDraft, basis: unknown): Proposal {
  return signProposal({ id: proposalId(caseId, d.kind, { gate: true, basis }), threadId: caseId, ...d });
}

export function priceVisitFromSlice(visitOrSheetId: string, refs: string[]): {
  visitId: string;
  visitDate: string;
  agency: Agency;
  kind: "depannage" | "revisite";
  contract: SliceContract | null;
  equipment: SliceEquipment | null;
  price: ReturnType<typeof priceVisit>;
  parts: { ref: string; label: string; qty: number; sellHt: number }[];
} | null {
  const v: SliceVisit | undefined = DATA.visits.find((x) => x.id === visitOrSheetId && refs.includes(x.clientRef));
  const j: SliceJobSheet | undefined = DATA.jobSheets.find((x) => x.id === visitOrSheetId && refs.includes(x.clientRef));
  if (!v && !j) return null;

  const agency: Agency = j ? "Vénissieux" : "Gennevilliers";
  const kind = (j?.type === "RETOUR" || v?.type === "revisite") ? "revisite" : "depannage";
  const visitDate = j ? j.visitDate : (v?.startedAt ?? "").slice(0, 10);
  const minutes = j?.siteMin ?? v?.siteMin ?? 60;
  const text = j ? j.observations : (v?.report ?? "");
  const parts = extractParts(j ? j.partsUsed : v!.partsUsed, text);
  const eqId = v?.equipmentId ?? (j?.material?.startsWith("EQ-") ? j.material : null);
  const { contract, equipment } = pickContract(refs, eqId);
  const price = priceVisit({
    agency,
    kind,
    contract: contract ? { plan: contract.formule, active: contract.statut === "actif" } : null,
    minutes,
    parts,
    clientAbsent: text.toLowerCase().includes("absent"),
  });
  return { visitId: visitOrSheetId, visitDate, agency, kind, contract, equipment, price, parts };
}

/**
 * Gate validates and prices every model-proposed action deterministically.
 * Anything ungrounded, forged, out-of-scope, or violating contract terms is explicitly REFUSED.
 */
export function applyGate(
  caseId: string,
  actions: TypedModelAction[],
  returnedRows: Map<string, AgentToolRow>,
  settings: Settings = defaults,
): GateResult {
  const entry = resolveCaseEntry(caseId);
  const refs = entry.clientRef ? linkedClientRefs(entry.clientRef) : [];
  const allowedSet = new Set(refs);
  const agency: Agency = entry.agency ?? "Vénissieux";
  const branchName = agency === "Vénissieux" ? "Lyon" : "Paris";

  const proposals: Proposal[] = [];
  const refused: GateRefusal[] = [];
  const draftTemplates: DraftTemplateBundle[] = [];
  const seenIds = new Set<string>();

  const ownerFor = (amount: number, isDispute: boolean) =>
    invoiceOwner(settings, amount, agency === "Vénissieux" && isDispute, branchName);

  for (const act of actions) {
    // 1. Strict provenance check: at least 1 rowId and every rowId must exist in tool outputs.
    const rowIds = [...new Set((act.rowIds ?? []).map((r) => r.trim()).filter(Boolean))];
    const missingIds = rowIds.filter((id) => !returnedRows.has(id));
    if (!rowIds.length || missingIds.length > 0) {
      refused.push({
        action: act.action,
        targetIds: act.targetIds,
        reason: missingIds.length
          ? `Refused: cited row(s) not returned by tools (${missingIds.join(", ")}).`
          : "Refused: action has no grounded row provenance.",
        rowIds,
      });
      continue;
    }

    // 2. Scope check: refuse if targetIds mention an unrelated clientRef.
    const foreignClient = act.targetIds.find((t) => /^(?:411LY|CLI-)/.test(t) && !allowedSet.has(t));
    if (foreignClient || (act.clientRef && !allowedSet.has(act.clientRef))) {
      refused.push({
        action: act.action,
        targetIds: act.targetIds,
        reason: `Scope violation: ${foreignClient ?? act.clientRef} does not belong to active case customer.`,
        rowIds,
      });
      continue;
    }

    // 3. No invented misuse exclusion clause!
    if (/misuse|mauvaise utilisation|exclusion/i.test(act.reason) && !/ask|question|confirm/i.test(act.reason)) {
      refused.push({
        action: act.action,
        targetIds: act.targetIds,
        reason: "Refused: conditions_contrats_2026.md has NO misuse exclusion clause. Ask a human instead of refusing coverage.",
        rowIds,
      });
      continue;
    }

    const ev = evidenceFromIds(rowIds, returnedRows, act.reason);

    if (act.action === "cancel_visit") {
      const planId = act.targetIds.find((id) => PLAN_BY_ID.has(id)) ?? (PLAN_BY_ID.has(caseId) ? caseId : undefined);
      const plan: SlicePlan | undefined = planId ? PLAN_BY_ID.get(planId) : undefined;
      if (!plan || !returnedRows.has(plan.planif_id)) {
        refused.push({ action: act.action, targetIds: act.targetIds, reason: "Refused: target planned visit not verified in tool output.", rowIds });
        continue;
      }
      const p = signDraft(caseId, {
        kind: "cancel_visit",
        title: `Confirm & cancel ${plan.planif_id}`,
        why: act.reason,
        rule: RULES.already_done,
        evidence: ev,
        needsApproval: true,
        owner: { role: "Dispatch", name: `${branchName} dispatch` },
      }, { cancel: plan.planif_id, rowIds });
      if (!seenIds.has(p.id)) { seenIds.add(p.id); proposals.push(p); }
      continue;
    }

    if (act.action === "draft_invoice") {
      const visitId = act.visitId ?? act.targetIds.find((id) => /^(?:LY\d{2}|INT-IDF)/.test(id));
      const priced = visitId ? priceVisitFromSlice(visitId, refs) : null;
      if (!priced) {
        refused.push({ action: act.action, targetIds: act.targetIds, reason: `Refused: visit ${visitId ?? "?"} not found for customer.`, rowIds });
        continue;
      }
      const existingInv = DATA.invoices.find((i) => i.visitId === priced.visitId && refs.includes(i.clientRef));
      if (existingInv) {
        // Check if existing invoice undercharged vs priced.price.totalHt
        const charged = existingInv.totalHt ?? 0;
        const shortfall = Math.round((priced.price.totalHt - charged) * 100) / 100;
        if (shortfall > 0.01) {
          const p = signDraft(caseId, {
            kind: "draft_invoice",
            title: `Supplemental invoice for ${existingInv.id}: +${eur(shortfall)} excl. VAT`,
            why: `Billed ${eur(charged)} excl. VAT, but 2026 rules give ${eur(priced.price.totalHt)} excl. VAT (omitted part/labour shortfall: ${eur(shortfall)} excl. VAT).`,
            rule: priced.contract ? RULES.invoice_block : RULES.invoice,
            evidence: ev,
            needsApproval: true,
            owner: ownerFor(shortfall, false),
            lines: priced.price.lines,
            amountHt: shortfall,
          }, { supplement: existingInv.id, shortfall });
          if (!seenIds.has(p.id)) { seenIds.add(p.id); proposals.push(p); }
          continue;
        }
        refused.push({ action: act.action, targetIds: act.targetIds, reason: `Refused: ${priced.visitId} is already invoiced on ${existingInv.id}.`, rowIds });
        continue;
      }
      const deadline = addDays(priced.visitDate, CUTOFF_DAYS);
      const p = signDraft(caseId, {
        kind: "draft_invoice",
        title: `Draft invoice for ${priced.visitId}: ${eur(priced.price.totalHt)} excl. VAT (cutoff ${deadline})`,
        why: `${act.reason} Computed by Gate (${priced.contract ? `${priced.contract.formule} ${priced.contract.statut === "actif" ? "active" : "inactive"}` : "out of contract"}). Cut-off: ${deadline}.`,
        rule: priced.contract ? RULES.invoice_block : RULES.invoice,
        evidence: ev,
        needsApproval: true,
        owner: ownerFor(priced.price.totalHt, false),
        lines: priced.price.lines,
        amountHt: priced.price.totalHt,
      }, { draftInv: priced.visitId, total: priced.price.totalHt });
      if (!seenIds.has(p.id)) { seenIds.add(p.id); proposals.push(p); }
      continue;
    }

    if (act.action === "block_invoice") {
      const invIds = [...new Set(act.targetIds.filter((id) => INVOICE_BY_ID.has(id) && allowedSet.has(INVOICE_BY_ID.get(id)!.clientRef)))];
      if (!invIds.length && act.invoiceId && INVOICE_BY_ID.has(act.invoiceId) && allowedSet.has(INVOICE_BY_ID.get(act.invoiceId)!.clientRef)) {
        invIds.push(act.invoiceId);
      }
      const invoices: SliceInvoice[] = invIds.map((id) => INVOICE_BY_ID.get(id)!).filter(Boolean);
      if (!invoices.length) {
        refused.push({ action: act.action, targetIds: act.targetIds, reason: "Refused: no valid invoice ID for this customer.", rowIds });
        continue;
      }
      let totalDelta = 0;
      const lines = [];
      const credited: string[] = [];
      for (const inv of invoices) {
        const priced = inv.visitId ? priceVisitFromSlice(inv.visitId, refs) : null;
        if (!priced || !returnedRows.has(inv.id)) {
          refused.push({ action: act.action, targetIds: [inv.id], reason: `Refused: missing invoice or pricing evidence for ${inv.id}.`, rowIds });
          continue;
        }
        const due = priced.price.totalHt;
        const delta = Math.round(((inv.totalHt ?? 0) - due) * 100) / 100;
        if (delta <= 0.01) {
          refused.push({ action: act.action, targetIds: [inv.id], reason: `Refused credit on ${inv.id}: charged ${eur(inv.totalHt ?? 0)} excl. VAT vs due ${eur(due)} excl. VAT (not overcharged).`, rowIds });
          continue;
        }
        totalDelta = Math.round((totalDelta + delta) * 100) / 100;
        credited.push(inv.id);
        lines.push({ label: `Credit ${inv.id} (${inv.visitId ?? "visit"})`, qty: 1, unitHt: delta, totalHt: delta });
      }
      if (totalDelta > 0.01) {
        const p = signDraft(caseId, {
          kind: "block_invoice",
          title: `Hold / credit ${credited.join(" + ")}: ${eur(totalDelta)} excl. VAT`,
          why: act.reason,
          rule: RULES.invoice_block,
          evidence: [...ev, ...credited.filter((id) => !ev.some((e) => e.rowId === id))
            .flatMap((id) => evidenceFromIds([id], returnedRows, act.reason))],
          needsApproval: true,
          owner: ownerFor(totalDelta, true),
          lines,
          amountHt: totalDelta,
        }, { block: credited, totalDelta });
        if (!seenIds.has(p.id)) { seenIds.add(p.id); proposals.push(p); }
      }
      continue;
    }

    if (act.action === "order_part") {
      const partRef = act.partRef ?? act.targetIds.find((id) => PRICE_BY_REF.has(id.toUpperCase()));
      const cat = partRef ? toCataloguePart(partRef.toUpperCase()) : null;
      if (!cat) {
        refused.push({ action: act.action, targetIds: act.targetIds, reason: `Refused: unknown part reference ${partRef ?? "?"}.`, rowIds });
        continue;
      }
      const plan = PLAN_BY_ID.get(caseId);
      const vanQty = plan ? (DATA.vans[plan.technicien]?.[cat.ref] ?? 0) : 0;
      const st = stockStatus(cat, agency, vanQty);
      const p = signDraft(caseId, {
        kind: "order_part",
        title: st === "local" ? `Reserve ${cat.ref} in ${agency}` : st === "other_agency" ? `Transfer ${cat.ref} from other agency` : `Order ${cat.ref}`,
        why: act.reason,
        rule: st === "local" ? RULES.part_on_shelf : RULES.part_missing,
        evidence: ev,
        needsApproval: true,
        owner: { role: "Warehouse", name: agency },
      }, { part: cat.ref, st });
      if (!seenIds.has(p.id)) { seenIds.add(p.id); proposals.push(p); }
      continue;
    }

    if (act.action === "warranty_claim") {
      const partRef = act.partRef ?? act.targetIds.find((id) => PRICE_BY_REF.has(id.toUpperCase()));
      const cat = partRef ? toCataloguePart(partRef.toUpperCase()) : null;
      const visitId = act.visitId ?? act.targetIds.find((id) => /^(?:LY\d{2}|INT-IDF)/.test(id));
      const priced = visitId ? priceVisitFromSlice(visitId, refs) : null;
      if (!cat || !priced?.equipment?.marque || !priced.equipment.date_mise_en_service) {
        refused.push({ action: act.action, targetIds: act.targetIds, reason: "Refused warranty claim: missing part, brand, or commissioning date.", rowIds });
        continue;
      }
      const w = warranty(cat, priced.equipment.marque, priced.equipment.date_mise_en_service, priced.visitDate);
      if (!w.eligible) {
        refused.push({ action: act.action, targetIds: act.targetIds, reason: `Refused warranty claim: ${w.reason}.`, rowIds });
        continue;
      }
      const p = signDraft(caseId, {
        kind: "warranty_claim",
        title: `File ${priced.equipment.marque} warranty claim: ${eur(w.amountHt)} excl. VAT`,
        why: act.reason,
        rule: RULES.warranty,
        evidence: ev,
        needsApproval: true,
        owner: { role: "Purchasing", name: "Warranty desk" },
        amountHt: w.amountHt,
      }, { warranty: visitId, part: cat.ref });
      if (!seenIds.has(p.id)) { seenIds.add(p.id); proposals.push(p); }
      continue;
    }

    if (act.action === "customer_message") {
      // Never send automatically; validate {{variables}} strictly via fill() if template provided!
      const rawTemplate = (act.template ?? "").trim();
      const targetInv = act.invoiceId ?? act.targetIds.find((id) => INVOICE_BY_ID.has(id)) ?? entry.invoiceId;
      const invoice = targetInv && INVOICE_BY_ID.get(targetInv);
      if (targetInv && (!invoice || !allowedSet.has(invoice.clientRef))) {
        refused.push({ action: act.action, targetIds: act.targetIds, reason: "Refused: invoice not found for this customer.", rowIds });
        continue;
      }
      const values = buildTemplateValues(caseId, targetInv);
      const message = rawTemplate || `Hello {{customer.name}}, we have reviewed your case and will follow up with you. Kind regards, {{sender.name}}.`;
      if (/\p{N}|€|\beuros?\b/iu.test(message.replace(/\{\{[^{}]*\}\}/g, ""))) {
        refused.push({ action: act.action, targetIds: act.targetIds, reason: "Refused: use {{variables}} for amounts, dates and identifiers in the reply.", rowIds });
        continue;
      }
      // Guard: strip any false "sent" claim from model text
      if (/\b(?:virement exécuté|email envoyé|message envoyé|facture supprimée|status=sent)\b/i.test(message)) {
        refused.push({ action: act.action, targetIds: act.targetIds, reason: "Refused: customer message cannot claim an automated send or payment execution.", rowIds });
        continue;
      }
      const checkFill: FillResult = fill(message, values);
      if (!checkFill.ok) {
        refused.push({
          action: act.action,
          targetIds: act.targetIds,
          reason: `Template blocked by Gate fill(): ${checkFill.message} (allowed variables: ${VARIABLES.join(", ")})`,
          rowIds,
        });
        continue;
      }
      // Keep {{variables}} intact on `template` for product's reverse flipboard animation, while signing safe message!
      if (values["customer.phone"] && isBlockedContact(values["customer.phone"])) {
        refused.push({ action: act.action, targetIds: act.targetIds, reason: "Refused: blocked contact address.", rowIds });
        continue;
      }
      const p = signDraft(caseId, {
        kind: "customer_message",
        title: "Customer message ready (requires approval)",
        why: act.reason,
        rule: RULES.already_done,
        evidence: ev,
        needsApproval: true,
        owner: { role: "Customer care", name: `${branchName} service` },
        message: checkFill.text,
      }, { msg: caseId, template: message });
      if (!seenIds.has(p.id)) {
        seenIds.add(p.id);
        proposals.push(p);
        draftTemplates.push({ proposalId: p.id, template: message, values, filled: checkFill });
      }
      continue;
    }

    if (act.action === "close_job" || act.action === "draft_quote") {
      const p = signDraft(caseId, {
        kind: act.action,
        title: act.action === "draft_quote" ? "Prepare replacement quote" : "Close completed job",
        why: act.reason,
        rule: act.action === "draft_quote" ? RULES.quote : RULES.close,
        evidence: ev,
        needsApproval: true,
        owner: { role: act.action === "draft_quote" ? "Sales" : "Dispatch", name: `${branchName} team` },
      }, { act: act.action, rowIds });
      if (!seenIds.has(p.id)) { seenIds.add(p.id); proposals.push(p); }
    }
  }

  return { proposals, refused, draftTemplates };
}
