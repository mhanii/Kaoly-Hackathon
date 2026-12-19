// Shared types. Agreed interface between engine, desk and phone. Change only through the orchestrator.
export type Agency = "Gennevilliers" | "Vénissieux";
export type Severity = "block" | "warn" | "info";
/** Where a fact comes from: the export file and the row id, shown to the user. */
export type Evidence = { file: string; rowId: string; date?: string; quote: string };

export type CheckKind =
  | "already_done"     // same part already fitted, fault closed after the origin visit
  | "double_booked"    // technician has another job in the same slot
  | "part_missing"     // part at zero in the local warehouse and in the technician's van
  | "part_on_shelf"    // waiting for a part that the local warehouse holds
  | "contract_expired";
export type Check = { kind: CheckKind; severity: Severity; title: string; detail: string; evidence: Evidence[] };

export type PlanJob = {
  id: string;                       // PLAN-2026-0008
  date: string; slot: string; agency: Agency;
  client: { ref: string; name: string; city?: string };
  equipment?: { id: string; label: string; brand?: string };
  technician: { id: string; name: string };
  kind: "depannage" | "revisite" | "preventive";
  priority: "P1" | "P2" | "P3";
  status: "en_cours" | "planifiee" | "en_attente_piece";
  part?: { ref: string; label: string };
  contract?: { id: string; plan: "Essentiel" | "Confort" | "Premium"; active: boolean };
  checks: Check[];
};

export type ThreadEvent = {
  id: string; at: string;
  kind: "call" | "visit" | "part" | "return" | "quote" | "invoice" | "payment" | "planned" | "note" | "decision";
  title: string; detail?: string; actor?: string; amountHt?: number; evidence?: Evidence;
};

/** What the model (or the rules fallback) read in the technician's words. Never a decision. */
export type Facts = {
  outcome: "fixed" | "part_needed" | "not_fixed" | "client_absent" | "unknown";
  parts: { ref?: string; label: string; heard: string }[];
  minutesOnSite?: number;
  replacementAdvised?: { what: string; heard: string };
  followUp?: string;
  missing: string[];                // questions to ask, in French. Never invent a value.
};

export type ProposalKind = "cancel_visit" | "close_job" | "draft_invoice" | "block_invoice" | "draft_quote" | "warranty_claim" | "customer_message" | "order_part";
export type Line = { label: string; qty: number; unitHt: number; totalHt: number; coveredBy?: string };
export type Proposal = {
  id: string;                       // hash(threadId + kind + facts): same input, same id
  threadId: string; kind: ProposalKind;
  title: string; why: string;       // plain French
  rule: { id: string; text: string };
  evidence: Evidence[];
  needsApproval: boolean;           // true for money, cancellations and customer commitments
  owner: { role: string; name: string };
  lines?: Line[]; amountHt?: number; message?: string;
  signature: string;                // server HMAC, checked again on approval
};

export type NoteResult = { transcript: string; readBy: "ai" | "rules"; model?: string; ms: number; facts: Facts; proposals: Proposal[] };
export type AuditEntry = {
  id: string; at: string; threadId: string; actor: string;
  action: "read" | "proposed" | "approved" | "rejected" | "duplicate_blocked" | "invalid_blocked";
  summary: string; ruleId?: string; proposalId?: string; inputHash?: string; model?: string;
};
export type Thread = { id: string; job: PlanJob; events: ThreadEvent[] };
export type ApiError = { error: string };

export type QueueId = "dispatch" | "quotes" | "billing" | "renewals" | "reminders";
export type QueueCase = {
  id: string; groupId: QueueId; agent: string; client: string; agency: Agency;
  date: string; title: string; detail: string; amount: number | null;
  proposal: Proposal;
};
export type QueueGroup = {
  id: QueueId; name: string; sentence: string; amount: number | null;
  amountType: "visits" | "unpriced" | "refunds" | "annual" | "receivable";
  count: number; cases: QueueCase[];
};

export type * from "./agent/types.ts";
