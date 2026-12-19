// Shared types and SSE wire contract for the cross-branch investigation agent.
// Re-exported from `@/lib/types` so engine and product share one exact interface.
import type { Agency, Evidence, Proposal } from "../types.ts";

/**
 * Branch/back-office systems the agent hops across during an investigation.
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
  | "get_contract"
  | "get_calls"
  | "get_emails"
  | "get_stock_and_vans"
  | "get_prices"
  | "get_company_rules"
  | "get_customer_links";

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
  | "planned_return"
  | "dual_siret"
  | "contested_invoice"
  | "other_planned"
  | "clean_control";

export type InvestigateCaseSummary = {
  id: string;
  category: InvestigateCaseCategory;
  clientRef: string;
  clientName: string;
  agency: Agency;
  date: string;
  title: string;
  priority?: "P1" | "P2" | "P3";
};

export type InvestigateRequest = {
  caseId: string;
  lang?: "en" | "fr";
  humanAnswer?: {
    questionId: string;
    answer: string;
  };
};

/**
 * SSE `event: step` payload on `POST /api/investigate`.
 * Shape: `{ n, why, tool, rows, found }` plus `system`, `branch`, `ms` for live UI tracking.
 */
export type InvestigateStepEvent = {
  n: number;
  why: string;
  tool: AgentToolName;
  system: AgentSystem;
  branch: Agency | "Shared";
  args?: Record<string, string | number | boolean>;
  rows: AgentToolRow[];
  found: string;
  ms: number;
};

/**
 * A factual claim produced at the end of an investigation.
 * Grounding invariant: every `rowId` MUST have been returned by a tool call in the same run,
 * otherwise the server drops the claim before streaming `result`.
 */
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
};

/**
 * SSE `event: result` payload on `POST /api/investigate`.
 * Shape: `{ story, claims, proposals, question? }` plus run metadata, mode label, and budget metrics.
 * When `GEMINI_API_KEY` is absent or falls back, `mode === "checklist"` and `modeLabel === "fixed checklist, no AI"`.
 */
export type InvestigateResultEvent = {
  caseId: string;
  mode: "ai" | "checklist";
  modeLabel: string;
  model?: string;
  contradiction: boolean;
  headline: string;
  story: string;
  claims: AgentClaim[];
  droppedClaimsCount: number;
  proposals: Proposal[];
  question?: AgentQuestion;
  stepsCount: number;
  elapsedMs: number;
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
  mode: "ai" | "checklist";
  modeLabel: string;
  startedAt: string;
};

/** SSE `event: error` payload on `POST /api/investigate`. */
export type InvestigateErrorEvent = {
  error: string;
};

/**
 * Wire protocol for `POST /api/investigate` (`Content-Type: text/event-stream; charset=utf-8`):
 *
 *   event: start
 *   data: <InvestigateStartEvent JSON>
 *
 *   event: step
 *   data: <InvestigateStepEvent JSON>   (0..12 times as tools execute)
 *
 *   event: result
 *   data: <InvestigateResultEvent JSON> (terminal event on success)
 *
 *   event: error
 *   data: <InvestigateErrorEvent JSON>  (terminal event on failure)
 *
 * `GET /api/investigate` returns JSON `{ cases: InvestigateCaseSummary[]; mode: "ai" | "checklist"; modeLabel: string }`.
 */
export type InvestigateStreamEvent =
  | { event: "start"; data: InvestigateStartEvent }
  | { event: "step"; data: InvestigateStepEvent }
  | { event: "result"; data: InvestigateResultEvent }
  | { event: "error"; data: InvestigateErrorEvent };
