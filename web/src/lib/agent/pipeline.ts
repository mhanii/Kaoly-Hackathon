import { unmask, type Run } from "../privacy/index.ts";
import type { Settings } from "../settings.ts";
import { applyGate } from "./gate.ts";
import { INVOICE_BY_ID } from "./data.ts";
import { resolveCaseEntry } from "./tools.ts";
import type { AgentClaim, AgentToolRow, AgentVerdictEvent, TypedModelAction } from "./types.ts";
import { replyTemplate } from "./writer.ts";

/** Only a checked case record can support a reply. Never reuse the model's
 * rationale, template or extra citations (e.g. an unverified refund or call). */
function prepareReply(
  action: TypedModelAction, caseId: string, entry: ReturnType<typeof resolveCaseEntry>,
  accepted: Map<string, AgentToolRow>,
): TypedModelAction | undefined {
  const { invoiceId, clientRef } = entry;
  if (!clientRef || (action.invoiceId && action.invoiceId !== invoiceId)) return;
  if (action.targetIds.some(id => INVOICE_BY_ID.has(id) && INVOICE_BY_ID.get(id)?.clientRef !== clientRef)) return;

  const invoice = invoiceId && INVOICE_BY_ID.get(invoiceId);
  const caseRow = accepted.get(caseId);
  const citesCase = action.rowIds.includes(caseId);
  if (invoice && invoice.clientRef === clientRef && accepted.get(invoice.id)?.file === invoice.file &&
      (citesCase || action.rowIds.includes(invoice.id))) {
    return { ...action, invoiceId: invoice.id, rowIds: [invoice.id], template: replyTemplate("invoice"),
      reason: "Acknowledge the invoice query without promising a credit or refund." };
  }
  if (!citesCase) return;
  if (caseRow?.file === "interventions_planifiees" && caseRow.fields?.clientRef === clientRef) {
    return { ...action, rowIds: [caseId], template: replyTemplate("visit"),
      reason: "Ask the customer to confirm by phone before changing the visit." };
  }
  if (caseRow?.file === "courriels" && caseId === entry.emailId) {
    return { ...action, rowIds: [caseId], template: replyTemplate("general"),
      reason: "Acknowledge the message while the case is under review." };
  }
}

export function gateReviewed(
  caseId: string, actions: TypedModelAction[], rows: Map<string, AgentToolRow>,
  claims: AgentClaim[], verdicts: AgentVerdictEvent[], run: Run, settings: Settings,
) {
  const supported = new Set(claims.flatMap(c => c.rowIds));
  const accepted = new Map([...rows].filter(([id]) => supported.has(id)));
  // A rejected interpretation does not invalidate a separately checked invoice
  // number or visit. For operational actions, shared evidence remains ambiguous.
  const verified = new Map(accepted);
  for (const v of verdicts) if (v.status !== "accepted") for (const id of v.rowIds) verified.delete(id);
  const entry = resolveCaseEntry(caseId);
  const reviewed = actions.filter(a => a.action !== "customer_message").map(a => ({ ...a, reason: unmask(a.reason, run) }));
  const gate = applyGate(caseId, reviewed, verified, settings);
  const replies: TypedModelAction[] = [];
  for (const action of actions) {
    if (action.action !== "customer_message") continue;
    const rowIds = [...new Set(action.rowIds.map(id => id.trim()))];
    const missing = rowIds.filter(id => !rows.has(id));
    const reply = !missing.length && prepareReply({ ...action, rowIds }, caseId, entry, accepted);
    if (reply) replies.push(reply);
    else gate.refused.push({
      action: action.action, targetIds: action.targetIds, rowIds,
      reason: missing.length ? `Reply blocked: missing source rows (${missing.join(", ")}).`
        : "Reply blocked: no matching verified invoice, email or visit for this customer.",
    });
  }
  const drafts = applyGate(caseId, replies, accepted, settings);
  gate.proposals.push(...drafts.proposals);
  gate.refused.push(...drafts.refused);
  gate.draftTemplates.push(...drafts.draftTemplates);
  // The fill context includes unrelated billing and contact details. Only the
  // substitutions actually shown in this reply belong in the stream and audit.
  for (const draft of gate.draftTemplates) {
    const used = new Set(draft.filled.ok ? draft.filled.used : []);
    draft.values = Object.fromEntries(Object.entries(draft.values).filter(([key]) => used.has(key)));
  }
  return gate;
}
