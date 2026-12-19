// Single source of truth for the four job titles, their agent tools, and approval rights.
// Browser-safe and Node-strip-types compatible (no server or framework imports).
// Both the agent tool list and the server approval checks import this table directly.
import type { AgentToolName } from "../agent/types.ts";
import type { Agency } from "../types.ts";

export type Title = "technician" | "dispatcher" | "accountant" | "director";

export type ApproveKind = "visit" | "invoice_correction" | "refund" | "brain_rule";

export const ACCOUNTANT_LIMIT_EUR = 3000;

export const ALL_TOOLS: readonly AgentToolName[] = [
  "get_plan",
  "get_visits",
  "get_job_sheets",
  "get_invoices",
  "search_client_invoices",
  "search_client_jobs",
  "get_contract",
  "get_calls",
  "get_emails",
  "get_stock_and_vans",
  "get_prices",
  "get_company_rules",
  "get_customer_links",
];

export type TitleSpec = {
  label: string;
  tools: readonly AgentToolName[];
  approve: readonly ApproveKind[];
  /** Maximum euro amount for invoice_correction approvals. null = no cap, 0 = none. */
  maxInvoiceEur: number | null;
  ownJobsOnly?: boolean;
  example: string;
};

export const TITLES: Record<Title, TitleSpec> = {
  technician: {
    label: "Technician",
    tools: ["get_plan", "get_job_sheets", "get_visits", "search_client_jobs", "get_stock_and_vans"],
    approve: [],
    maxInvoiceEur: 0,
    ownJobsOnly: true,
    example: "What do I need for my next job? (part, van or depot). Asks about an invoice -> refused.",
  },
  dispatcher: {
    label: "Dispatcher",
    tools: ["get_plan", "get_visits", "get_job_sheets", "search_client_jobs", "get_calls", "get_stock_and_vans", "get_company_rules"],
    approve: ["visit"],
    maxInvoiceEur: 0,
    example: "PLAN-2026-0087: compressor already fitted, cancel after a call to the customer.",
  },
  accountant: {
    label: "Accountant",
    tools: [
      "get_invoices",
      "search_client_invoices",
      "get_contract",
      "get_emails",
      "get_prices",
      "get_company_rules",
      "get_job_sheets",
      "get_visits",
      "search_client_jobs",
      "get_customer_links",
    ],
    approve: ["invoice_correction"],
    maxInvoiceEur: ACCOUNTANT_LIMIT_EUR,
    example: "Email M033418: one invoice becomes four; corrects the 2 unpaid; refund goes to the director.",
  },
  director: {
    label: "Director",
    tools: ALL_TOOLS,
    approve: ["visit", "invoice_correction", "refund", "brain_rule"],
    maxInvoiceEur: null,
    example: "Approves the refund question; the answer becomes a company brain rule.",
  },
};

export const TITLE_ORDER: readonly Title[] = [
  "technician",
  "dispatcher",
  "accountant",
  "director",
];

export type Person = {
  id: string;
  name: string;
  title: Title;
  roleLabel: string;
  branch: Agency | "all";
};

/** Four real synthetic employees from brevane.db (salaries table) for the local demo switch. */
export const PEOPLE: readonly Person[] = [
  {
    id: "E104",
    name: "Romain Maillard",
    title: "technician",
    roleLabel: "Technician (Lyon)",
    branch: "Vénissieux",
  },
  {
    id: "E040",
    name: "Mélanie François",
    title: "dispatcher",
    roleLabel: "Dispatcher (Lyon)",
    branch: "Vénissieux",
  },
  {
    id: "E152",
    name: "Maxime Rodriguez",
    title: "accountant",
    roleLabel: "Accountant (Lyon)",
    branch: "Vénissieux",
  },
  {
    id: "E001",
    name: "Marion Kone",
    title: "director",
    roleLabel: "Director (HQ)",
    branch: "all",
  },
];

export const DEFAULT_PERSON_ID = "E001";
export const PEOPLE_BY_ID = new Map<string, Person>(PEOPLE.map((p) => [p.id, p]));

export function isTitle(value: unknown): value is Title {
  return typeof value === "string" && value in TITLES;
}

export function toolsForTitle(title: Title): readonly AgentToolName[] {
  return TITLES[title].tools;
}

export function lockedToolsForTitle(title: Title): readonly AgentToolName[] {
  const allowed = new Set(TITLES[title].tools);
  return ALL_TOOLS.filter((tool) => !allowed.has(tool));
}

export function canUseTool(title: Title, tool: AgentToolName): boolean {
  return TITLES[title].tools.includes(tool);
}

const TOOL_LABELS: Record<AgentToolName, string> = {
  get_plan: "planned jobs",
  get_visits: "field visits",
  get_job_sheets: "job sheets",
  get_invoices: "invoices",
  search_client_invoices: "invoices",
  search_client_jobs: "job history",
  get_contract: "contracts",
  get_calls: "phone calls",
  get_emails: "emails",
  get_stock_and_vans: "stock and vans",
  get_prices: "prices",
  get_company_rules: "company rules",
  get_customer_links: "customer links",
};

export function toolRefusalMessage(tool: AgentToolName): string {
  return `Your role cannot see ${TOOL_LABELS[tool]}`;
}

export type ApprovalCheck = {
  ok: boolean;
  reason?: string;
  requiredTitle?: Title;
};

export function canApprove(
  title: Title,
  kind: ApproveKind,
  amountEur?: number,
): ApprovalCheck {
  const spec = TITLES[title];
  if (!spec.approve.includes(kind)) {
    const requiredTitle: Title = kind === "visit" ? "dispatcher" : "director";
    const label =
      kind === "visit"
        ? "confirm or cancel visits"
        : kind === "invoice_correction"
          ? "approve invoice corrections"
          : kind === "refund"
            ? "approve refunds"
            : "change company brain rules";
    return {
      ok: false,
      reason: `${spec.label} cannot ${label}. Escalate to ${TITLES[requiredTitle].label}.`,
      requiredTitle,
    };
  }
  if (kind === "invoice_correction" && typeof amountEur === "number") {
    const absAmount = Math.abs(amountEur);
    if (spec.maxInvoiceEur !== null && absAmount > spec.maxInvoiceEur) {
      return {
        ok: false,
        reason: `${spec.label} limit is EUR ${spec.maxInvoiceEur.toLocaleString("en-IE")} (requested EUR ${absAmount.toFixed(2)}). Escalate to Director.`,
        requiredTitle: "director",
      };
    }
  }
  return { ok: true };
}
