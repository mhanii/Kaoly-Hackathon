// Shared types and SSE wire contract for the multi-agent cross-branch system (Investigator, Checker, Writer, Gate).
// Re-exported from `@/lib/types` so engine, agents, and product share one exact interface.
import type { FillResult, MaskResult, Replacement, TokenKind, VariableName } from "../privacy/index.ts";
import type { Agency, Evidence, Proposal } from "../types.ts";

export type AgentName = "investigator" | "checker" | "writer" | "brain";
export type AgentRole = "investigator" | "reminder" | "renewal";
export type Title = "technician" | "dispatcher" | "accountant" | "director";

/**
 * Branch/back-office systems the agents hop across during an investigation.
 * Maps 1-to-1 to UI stations for the live horse animation.
 */
export type AgentSystem =
  | "planning"    // interventions_planifiees (Shared dispatch board)
  | "paris_field" // interventions_idf (Paris mobile field app)
  | "lyon_sheets" // interventions_lyon (Lyon paper slips re-keyed in Excel)
  | "finance"     // factures_idf_sage + factures_lyon_ebp (Sage 100 / EBP invoices)
  | "contracts"   // contrats_maintenance + parc_equipements (HQ contracts + equipment park)
  | "aircall"     // appels_aircall (Phone call logs)
  | "emails"      // courriels (Shared mailboxes)
  | "stock"       // stock_magasins + stock_vehicules (Warehouses + van kits)
  | "catalogue"   // catalogue_pieces + grille_tarifaire_2026 (Parts prices & rate cards)
  | "rules"       // Company rules & policy deadlines (contract cover, 6-week billing cap, warranty)
  | "crm";        // clients_idf_sellsy + clients_lyon_ebp + salaries (SIRET & initials links)

export type AgentToolName =
  | "get_plan"
  | "get_visits"
  | "get_job_sheets"
  | "get_invoices"
  | "search_client_invoices"
  | "search_client_jobs"
  | "get_contract"
  | "get_calls"
  | "get_emails"
  | "get_stock_and_vans"
  | "get_prices"
  | "get_company_rules"
  | "get_customer_links";

/** Four core verdict states per investigated item. */
export type AgentVerdictStatus = "proven" | "not_proven" | "ask_human" | "nothing_wrong";

/** Every row returned by a read-only tool carries its exact source table and primary id. */
export type AgentToolRow = {
  rowId: string;
  file: string;
  branch: Agency | "Shared";
  date?: string;
  label: string;
  quote?: string;
  fields?: Record<string, string | number | boolean | null>;
};

export type InvestigateCaseCategory =
  | "email_dispute"
  | "planned_return"
  | "dual_siret"
  | "contested_invoice"
  | "other_planned"
  | "clean_control"
  | "free_text";

export type InvestigateCaseSummary = {
  id: string;
  category: InvestigateCaseCategory;
  clientRef: string;
  clientName: string;
  agency: Agency;
  date: string;
  title: string;
  priority?: "P1" | "P2" | "P3";
  invoiceId?: string;
};

export type InvestigateRequest = {
  caseId: string;
  lang?: "en" | "fr";
  role?: AgentRole;
  title?: Title;
  /** Optional untrusted customer/judge message (e.g., from phone QR or custom text). */
  message?: string;
  /** Optional email override for testing/attack evaluation (strictly treated as untrusted data). */
  emailOverride?: {
    subject?: string;
    body?: string;
  };
  humanAnswer?: {
    questionId: string;
    answer: string;
    who?: string;
  };
};

/**
 * Typed action proposed by the AI model.
 * Gate (code, not AI) prices and signs valid actions, or refuses invalid/ungrounded ones.
 */
export type TypedActionKind =
  | "cancel_visit"
  | "close_job"
  | "draft_invoice"
  | "block_invoice"
  | "draft_quote"
  | "warranty_claim"
  | "customer_message"
  | "order_part";

export type TypedModelAction = {
  action: TypedActionKind;
  targetIds: string[];
  visitId?: string;
  invoiceId?: string;
  partRef?: string;
  clientRef?: string;
  reason: string;
  rowIds: string[];
  /** Optional {{variables}}-only draft template from the model/writer; Gate checks fill() and supplies real values. */
  template?: string;
};

export type GateRefusal = {
  action: string;
  targetIds: string[];
  reason: string;
  rowIds: string[];
};

export type InvoiceVerdict = {
  invoiceId: string;
  verdict: "proven_wrong" | "not_proven" | "ask_human" | "correct";
  /** Preserve the original decision in the audit even when review is required. */
  investigatorVerdict?: InvoiceVerdict["verdict"];
  review?: "accepted" | "disputed" | "missing" | "unchecked";
  reason: string;
  rowIds: string[];
};

export type InvestigatorOutput = {
  status: "complete" | "ask_human" | "not_finished";
  verdictStatus: AgentVerdictStatus;
  verdict: string;
  contradiction: boolean;
  headline: string;
  story: string;
  claims: { text: string; rowIds: string[] }[];
  invoiceVerdicts?: InvoiceVerdict[];
  actions: TypedModelAction[];
  question?: {
    id: string;
    prompt: string;
    options?: string[];
    impact: string;
  };
};

/** SSE `event: step` payload on `POST /api/investigate`. */
export type InvestigateStepEvent = {
  n: number;
  agent: AgentName;
  why: string;
  tool: AgentToolName;
  system: AgentSystem;
  branch: Agency | "Shared";
  args?: Record<string, string | number | boolean>;
  rows: AgentToolRow[];
  found: string;
  ms: number;
};

export type AgentClaim = {
  id: string;
  text: string;
  rowIds: string[];
  evidence: Evidence[];
};

export type AgentQuestion = {
  id: string;
  prompt: string;
  options?: string[];
  impact: string;
  answered?: string;
  answeredBy?: string;
  answeredAt?: string;
};

export type AgentVerdictEvent = {
  agent: AgentName;
  claimId: string;
  status: "accepted" | "rejected" | "recheck";
  reason: string;
  rowIds: string[];
  recheckHint?: string;
};

export type DraftTemplateBundle = {
  proposalId: string;
  template: string;
  values: Partial<Record<VariableName, string>>;
  filled: FillResult;
};

export type AgentDraftEvent = {
  agent: "writer";
  draft: DraftTemplateBundle;
};

export type AgentRefusedEvent = {
  agent: "gate";
  refusal: GateRefusal;
};

export type InvestigatePrivacySummary = {
  maskedCount: number;
  kinds: Partial<Record<TokenKind, number>>;
  seenByAi: string;
  shownToHuman: string;
  replacements: Replacement[];
};

export type RunAgentMetrics = {
  agent: AgentName;
  model?: string;
  calls: number;
  steps: number;
  durationMs: number;
  tokens: { prompt: number; completion: number; total: number };
  costUsd: number;
};

export type InvestigateResultEvent = {
  caseId: string;
  runRecordId: string;
  role: AgentRole;
  mode: "ai" | "checklist";
  modeLabel: string;
  model?: string;
  status: "complete" | "ask_human" | "not_finished";
  verdictStatus: AgentVerdictStatus;
  verdict: string;
  contradiction: boolean;
  headline: string;
  story: string;
  claims: AgentClaim[];
  droppedClaimsCount: number;
  invoiceVerdicts?: InvoiceVerdict[];
  proposals: Proposal[];
  refused: GateRefusal[];
  verdicts: AgentVerdictEvent[];
  draftTemplates: DraftTemplateBundle[];
  privacy: InvestigatePrivacySummary;
  question?: AgentQuestion;
  stepsCount: number;
  elapsedMs: number;
  tokens: { prompt: number; completion: number; total: number };
  estimatedCostUsd: number;
  budget: {
    maxSteps: number;
    maxMs: number;
    maxCostUsd: number;
  };
};

/** SSE `event: start` payload on `POST /api/investigate`. */
export type InvestigateStartEvent = {
  caseId: string;
  agent: AgentName;
  role: AgentRole;
  mode: "ai" | "checklist";
  modeLabel: string;
  model?: string;
  startedAt: string;
  inputPreview?: {
    real: string;
    masked: string;
    mask: MaskResult;
  };
};

/** SSE `event: error` payload on `POST /api/investigate`. */
export type InvestigateErrorEvent = {
  error: string;
};

export type RunRecord = {
  runId: string;
  caseId: string;
  recordedAt: string;
  isRecordedReplay?: boolean;
  mode: "ai" | "checklist";
  modeLabel: string;
  model?: string;
  status: "complete" | "ask_human" | "not_finished";
  durationMs: number;
  tokens: { prompt: number; completion: number; total: number };
  costUsd: number;
  maskedCount: number;
  agents: RunAgentMetrics[];
  steps: InvestigateStepEvent[];
  verdicts: AgentVerdictEvent[];
  drafts: DraftTemplateBundle[];
  refused: GateRefusal[];
  result: InvestigateResultEvent;
};

export type InvestigateStreamEvent =
  | { event: "start"; data: InvestigateStartEvent }
  | { event: "step"; data: InvestigateStepEvent }
  | { event: "verdict"; data: AgentVerdictEvent }
  | { event: "draft"; data: AgentDraftEvent }
  | { event: "refused"; data: AgentRefusedEvent }
  | { event: "result"; data: InvestigateResultEvent }
  | { event: "error"; data: InvestigateErrorEvent };
