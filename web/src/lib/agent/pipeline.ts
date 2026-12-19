import { unmask, type Run } from "../privacy/index.ts";
import type { Settings } from "../settings.ts";
import { applyGate } from "./gate.ts";
import { INVOICE_BY_ID } from "./data.ts";
import { resolveCaseEntry } from "./tools.ts";
import type { AgentClaim, AgentToolRow, AgentVerdictEvent, TypedModelAction } from "./types.ts";
import { replyTemplate } from "./writer.ts";

/** Actions cite rows, not claims. Shared evidence with a rejected claim is ambiguous. */
export function gateReviewed(
  caseId: string, actions: TypedModelAction[], rows: Map<string, AgentToolRow>,
  claims: AgentClaim[], verdicts: AgentVerdictEvent[], run: Run, settings: Settings,
) {
  const supported = new Set(claims.flatMap(c => c.rowIds));
  for (const v of verdicts) if (v.status !== "accepted") for (const id of v.rowIds) supported.delete(id);
  const verified = new Map([...rows].filter(([id]) => supported.has(id)));
  const entry = resolveCaseEntry(caseId);
  const reviewed = actions.map(action => {
    const reason = unmask(action.reason, run);
    if (action.action !== "customer_message") return { ...action, reason };
    // Never use the investigator's prose or fill a model-selected invoice outside reviewed evidence.
    const invoiceId = entry.invoiceId ?? action.invoiceId ?? action.targetIds.find(id => INVOICE_BY_ID.has(id));
    const invoice = invoiceId && verified.has(invoiceId) && INVOICE_BY_ID.get(invoiceId)?.clientRef === entry.clientRef;
    const kind = invoice ? "invoice" : verified.get(caseId)?.file === "interventions_planifiees" ? "visit" : "general";
    return { ...action, reason, template: replyTemplate(kind), invoiceId: invoice ? invoiceId : undefined,
      targetIds: action.targetIds.filter(id => !INVOICE_BY_ID.has(id) || (invoice && id === invoiceId)) };
  });
  const gate = applyGate(caseId, reviewed, verified, settings);
  // The fill context includes unrelated billing and contact details. Only the
  // substitutions actually shown in this reply belong in the stream and audit.
  for (const draft of gate.draftTemplates) {
    const used = new Set(draft.filled.ok ? draft.filled.used : []);
    draft.values = Object.fromEntries(Object.entries(draft.values).filter(([key]) => used.has(key)));
  }
  return gate;
}
