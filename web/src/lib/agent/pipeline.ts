import { unmask, type Run } from "../privacy/index.ts";
import type { Settings } from "../settings.ts";
import { applyGate } from "./gate.ts";
import { INVOICE_BY_ID } from "./data.ts";
import { resolveCaseEntry } from "./tools.ts";
import type { AgentToolRow, AgentVerdictEvent, TypedModelAction } from "./types.ts";
import { replyTemplate } from "./writer.ts";

/** Only a real case record can support a neutral reply. Never reuse the model's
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
  verdicts: AgentVerdictEvent[], run: Run, settings: Settings,
) {
  // A disagreement is about a claim, not the existence of the source. Keep
  // the full tool map for Gate's independent pricing and provenance checks.
  const disputed = new Set(verdicts.filter(v => v.status !== "accepted").flatMap(v => v.rowIds));
  const entry = resolveCaseEntry(caseId);
  const reviewed: TypedModelAction[] = [];
  const refused = [];
  for (const action of actions) {
    const rowIds = [...new Set(action.rowIds.map(id => id.trim()))];
    let draft: TypedModelAction = { ...action, rowIds, reason: unmask(action.reason, run) };
    if (action.action === "customer_message") {
      const missing = rowIds.filter(id => !rows.has(id));
      const reply = !missing.length && prepareReply(draft, caseId, entry, rows);
      if (!reply) {
        refused.push({
          action: action.action, targetIds: action.targetIds, rowIds,
          reason: missing.length ? `Reply blocked: missing source rows (${missing.join(", ")}).`
            : "Reply blocked: no matching invoice, email or visit for this customer.",
        });
        continue;
      }
      draft = reply;
    }
    if ([...draft.rowIds, ...draft.targetIds].some(id => disputed.has(id))) {
      draft.reason = `Human review required: check the disputed evidence. ${draft.reason}`;
    }
    reviewed.push(draft);
  }
  const gate = applyGate(caseId, reviewed, rows, settings);
  gate.refused.push(...refused);
  // The fill context includes unrelated billing and contact details. Only the
  // substitutions actually shown in this reply belong in the stream and audit.
  for (const draft of gate.draftTemplates) {
    const used = new Set(draft.filled.ok ? draft.filled.used : []);
    draft.values = Object.fromEntries(Object.entries(draft.values).filter(([key]) => used.has(key)));
  }
  return gate;
}
