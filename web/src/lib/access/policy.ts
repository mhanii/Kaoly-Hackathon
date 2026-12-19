// Pure browser-safe RBAC policy: single source of truth shared by API routes and useActor().
// Server ALWAYS enforces independently from the verified httpOnly cookie; UI hints never grant authority.
import type { Agency, Proposal, ProposalKind } from "../types.ts";
import type { Change, Setting } from "../brain.ts";
import { defaults, type Settings } from "../settings.ts";
import type { Title } from "./titles.ts";

export type Role = "technician" | "dispatcher" | "accounting" | "cfo" | "director" | "agent";

export function roleToTitle(role: Role): Title {
  switch (role) {
    case "technician":
      return "technician";
    case "dispatcher":
      return "dispatcher";
    case "accounting":
      return "accountant";
    case "cfo":
    case "director":
      return "director";
    case "agent":
      return "technician";
  }
}
export type BranchScope = Agency | "all";
export type AutonomyMode = "supervised" | "draft_only" | "auto_low_risk";

export type Action =
  | "view_job"
  | "add_note"
  | "answer_question"
  | "visit_decide"
  | "billing_correct"
  | "reminder_decide"
  | "refund_decide"
  | "quote_decide"
  | "brain_propose"
  | "brain_approve"
  | "set_autonomy";

export type Person = {
  id: string;
  name: string;
  role: Role;
  title: string;
  titleFr: string;
  branch: BranchScope;
  matricule?: string;
  isAgent: boolean;
};

/**
 * Real synthetic Brévane staff taken from `brevane.db` (`salaries` table + interviews).
 * Used as a demo switch (no passwords), NEVER as real authentication.
 */
export const PEOPLE: Person[] = [
  {
    id: "E001",
    name: "Marion Kone",
    role: "director",
    title: "CEO (Director)",
    titleFr: "CEO (Director)",
    branch: "all",
    matricule: "E001",
    isAgent: false,
  },
  {
    id: "E002",
    name: "Lina Poirier",
    role: "cfo",
    title: "Finance Manager (CFO)",
    titleFr: "Finance Manager (CFO)",
    branch: "all",
    matricule: "E002",
    isAgent: false,
  },
  {
    id: "E152",
    name: "Maxime Rodriguez",
    role: "accounting",
    title: "Lyon Accounting",
    titleFr: "Lyon Accounting",
    branch: "Vénissieux",
    matricule: "E152",
    isAgent: false,
  },
  {
    id: "E149",
    name: "Adrien Faure",
    role: "accounting",
    title: "Paris Accounting",
    titleFr: "Paris Accounting",
    branch: "Gennevilliers",
    matricule: "E149",
    isAgent: false,
  },
  {
    id: "E040",
    name: "Mélanie François",
    role: "dispatcher",
    title: "Lyon Dispatcher",
    titleFr: "Lyon Dispatcher",
    branch: "Vénissieux",
    matricule: "E040",
    isAgent: false,
  },
  {
    id: "E037",
    name: "Isabelle Renault",
    role: "dispatcher",
    title: "Paris Dispatcher",
    titleFr: "Paris Dispatcher",
    branch: "Gennevilliers",
    matricule: "E037",
    isAgent: false,
  },
  {
    id: "E105",
    name: "Sandrine Boyer",
    role: "technician",
    title: "Lyon Technician",
    titleFr: "Lyon Technician",
    branch: "Vénissieux",
    matricule: "E105",
    isAgent: false,
  },
  {
    id: "E104",
    name: "Romain Maillard",
    role: "technician",
    title: "Lyon Technician",
    titleFr: "Lyon Technician",
    branch: "Vénissieux",
    matricule: "E104",
    isAgent: false,
  },
  {
    id: "AG-CHURRO",
    name: "Churro",
    role: "agent",
    title: "Investigation Agent",
    titleFr: "Investigation Agent",
    branch: "all",
    isAgent: true,
  },
];

/** Default actor can complete the full main demo case (M033418, refunds, rules, cancellations). */
export const DEFAULT_ACTOR_ID = "E001";
export const PEOPLE_BY_ID = new Map(PEOPLE.map((p) => [p.id, p]));

export type PermissionRule = {
  role: Role;
  action: Action;
  branch: "own" | "any" | "none";
  /** "brain_limit" uses settings.approvalLimit; null means no euro cap; 0 means forbidden. */
  amountLimit: "brain_limit" | null | 0;
  ownJobsOnly?: boolean;
};

/**
 * SINGLE permission table used by every server route and the client `can()` hook.
 * Absence of a matching rule = DENIED (default-deny).
 */
export const PERMISSIONS: PermissionRule[] = [
  // Technician: own jobs + notes + propose brain changes. Approves NOTHING.
  { role: "technician", action: "view_job", branch: "own", amountLimit: null, ownJobsOnly: true },
  { role: "technician", action: "add_note", branch: "own", amountLimit: null, ownJobsOnly: true },
  { role: "technician", action: "brain_propose", branch: "any", amountLimit: null },

  // Dispatcher: view/add notes + confirm/cancel visits & parts orders of their branch.
  { role: "dispatcher", action: "view_job", branch: "own", amountLimit: null },
  { role: "dispatcher", action: "add_note", branch: "own", amountLimit: null },
  { role: "dispatcher", action: "answer_question", branch: "own", amountLimit: null },
  { role: "dispatcher", action: "visit_decide", branch: "own", amountLimit: null },
  { role: "dispatcher", action: "quote_decide", branch: "own", amountLimit: "brain_limit" },
  { role: "dispatcher", action: "brain_propose", branch: "any", amountLimit: null },

  // Branch accounting: corrections & reminders of their branch up to brain approvalLimit.
  { role: "accounting", action: "view_job", branch: "own", amountLimit: null },
  { role: "accounting", action: "answer_question", branch: "own", amountLimit: null },
  { role: "accounting", action: "billing_correct", branch: "own", amountLimit: "brain_limit" },
  { role: "accounting", action: "reminder_decide", branch: "own", amountLimit: "brain_limit" },
  { role: "accounting", action: "quote_decide", branch: "own", amountLimit: "brain_limit" },
  { role: "accounting", action: "brain_propose", branch: "any", amountLimit: null },

  // CFO: both branches, above limit, refunds, money rules (approvalLimit, reminderDays).
  { role: "cfo", action: "view_job", branch: "any", amountLimit: null },
  { role: "cfo", action: "answer_question", branch: "any", amountLimit: null },
  { role: "cfo", action: "billing_correct", branch: "any", amountLimit: null },
  { role: "cfo", action: "reminder_decide", branch: "any", amountLimit: null },
  { role: "cfo", action: "refund_decide", branch: "any", amountLimit: null },
  { role: "cfo", action: "quote_decide", branch: "any", amountLimit: null },
  { role: "cfo", action: "brain_propose", branch: "any", amountLimit: null },
  { role: "cfo", action: "brain_approve", branch: "any", amountLimit: null },

  // Director: everything, and the ONLY role allowed to change agent autonomy.
  { role: "director", action: "view_job", branch: "any", amountLimit: null },
  { role: "director", action: "add_note", branch: "any", amountLimit: null },
  { role: "director", action: "answer_question", branch: "any", amountLimit: null },
  { role: "director", action: "visit_decide", branch: "any", amountLimit: null },
  { role: "director", action: "billing_correct", branch: "any", amountLimit: null },
  { role: "director", action: "reminder_decide", branch: "any", amountLimit: null },
  { role: "director", action: "refund_decide", branch: "any", amountLimit: null },
  { role: "director", action: "quote_decide", branch: "any", amountLimit: null },
  { role: "director", action: "brain_propose", branch: "any", amountLimit: null },
  { role: "director", action: "brain_approve", branch: "any", amountLimit: null },
  { role: "director", action: "set_autonomy", branch: "any", amountLimit: null },

  // Agent: read + propose only. ZERO approval rights.
  { role: "agent", action: "view_job", branch: "any", amountLimit: null },
  { role: "agent", action: "brain_propose", branch: "any", amountLimit: null },
];

export const RULE_OWNERS: Record<Setting, { roles: Role[]; label: string }> = {
  approvalLimit: { roles: ["cfo", "director"], label: "Finance (CFO or Director)" },
  reminderDays: { roles: ["cfo", "director"], label: "Finance (CFO or Director)" },
  lyonDisputes: { roles: ["director"], label: "the Director" },
  renewalDays: { roles: ["director"], label: "the Director" },
};

export type PermissionContext = {
  branch?: Agency | "all";
  amountHt?: number;
  assignedTechId?: string;
  settings?: Settings;
  brainChange?: Change;
  proposedById?: string;
};

export type PermissionDecision = {
  allowed: boolean;
  reason?: string;
  approver?: string;
  code?: "agent_forbidden" | "role_forbidden" | "branch_mismatch" | "over_limit" | "not_own_job" | "not_rule_owner" | "self_elevation";
};

const fmtEur = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n)} euros`;
const branchLabel = (b?: Agency | "all") => (b === "Vénissieux" ? "Lyon" : b === "Gennevilliers" ? "Paris" : "that branch");

export function raisesOwnPower(actor: Person, change: Change, settings: Settings): boolean {
  if (actor.role === "director") return false;
  if (change.key === "approvalLimit") {
    // Non-directors cannot approve limit changes they proposed themselves (e.g., CFO pulling more cases under their gate).
    return change.value !== settings.approvalLimit;
  }
  if (change.key === "lyonDisputes") {
    // Routing Lyon disputes to your own branch expands your authority.
    return (change.value === "Lyon" && actor.branch === "Vénissieux") || (change.value === "Paris" && actor.branch === "Gennevilliers");
  }
  return false;
}

export function checkPermission(actor: Person, action: Action, ctx: PermissionContext = {}): PermissionDecision {
  const settings = ctx.settings ?? defaults;
  if (actor.isAgent || actor.role === "agent") {
    if (action === "view_job" || action === "brain_propose") return { allowed: true };
    return {
      allowed: false,
      code: "agent_forbidden",
      approver: "a human owner",
      reason: "Agents have no approval rights. A human must approve.",
    };
  }

  // Brain approvals carry per-rule ownership + self-elevation protection.
  if (action === "brain_approve" && ctx.brainChange) {
    const owner = RULE_OWNERS[ctx.brainChange.key];
    if (!owner.roles.includes(actor.role)) {
      return {
        allowed: false,
        code: "not_rule_owner",
        approver: owner.label,
        reason: `Only ${owner.label} can approve changes to this rule.`,
      };
    }
    if (ctx.proposedById && ctx.proposedById === actor.id && raisesOwnPower(actor, ctx.brainChange, settings)) {
      return {
        allowed: false,
        code: "self_elevation",
        approver: actor.role === "cfo" ? "the Director" : owner.label,
        reason: "You cannot approve your own proposal when it expands your authority.",
      };
    }
    return { allowed: true };
  }

  const rule = PERMISSIONS.find((r) => r.role === actor.role && r.action === action);
  if (!rule) {
    const approverMap: Record<Action, string> = {
      view_job: "authorized branch staff",
      add_note: "the assigned technician, dispatch, or Director",
      answer_question: "dispatch, accounting, Finance, or the Director",
      visit_decide: `${branchLabel(ctx.branch)} dispatch or the Director`,
      billing_correct: `${branchLabel(ctx.branch)} accounting (up to ${fmtEur(settings.approvalLimit)}) or Finance`,
      reminder_decide: `${branchLabel(ctx.branch)} accounting (up to ${fmtEur(settings.approvalLimit)}) or Finance`,
      refund_decide: "Finance (CFO or Director)",
      quote_decide: `${branchLabel(ctx.branch)} staff, Finance, or the Director`,
      brain_propose: "any team member",
      brain_approve: "the rule owner (Finance or Director)",
      set_autonomy: "the Director",
    };
    const msg =
      action === "refund_decide"
        ? "Only Finance (CFO or Director) can approve refunds."
        : action === "set_autonomy"
          ? "Only the Director can change agent autonomy."
          : action === "visit_decide"
            ? `Only ${branchLabel(ctx.branch)} dispatch or the Director can confirm or cancel ${branchLabel(ctx.branch)} visits.`
            : action === "billing_correct" || action === "reminder_decide"
              ? `Only Finance or ${branchLabel(ctx.branch)} accounting can approve this.`
              : `Only ${approverMap[action]} can perform this action.`;
    return { allowed: false, code: "role_forbidden", approver: approverMap[action], reason: msg };
  }

  // Branch scoping.
  if (rule.branch === "own" && ctx.branch && ctx.branch !== "all" && actor.branch !== "all" && actor.branch !== ctx.branch) {
    const want = branchLabel(ctx.branch);
    const approver = action === "visit_decide" ? `${want} dispatch or the Director` : `${want} accounting, CFO, or Director`;
    return {
      allowed: false,
      code: "branch_mismatch",
      approver,
      reason: `Only ${approver} can handle ${want} cases.`,
    };
  }

  // Technician own-job scoping.
  if (rule.ownJobsOnly && ctx.assignedTechId && actor.matricule && ctx.assignedTechId !== actor.matricule) {
    return {
      allowed: false,
      code: "not_own_job",
      approver: `technician ${ctx.assignedTechId}, dispatch, or Director`,
      reason: "Technicians can only view and annotate their own assigned jobs.",
    };
  }

  // Amount limit check.
  const amount = Math.abs(ctx.amountHt ?? 0);
  if (rule.amountLimit === "brain_limit" && amount > settings.approvalLimit) {
    return {
      allowed: false,
      code: "over_limit",
      approver: "Finance (CFO or Director)",
      reason: `Only Finance can approve above ${fmtEur(settings.approvalLimit)}.`,
    };
  }

  return { allowed: true };
}

export function isRefundProposal(p: Pick<Proposal, "kind" | "title" | "why">): boolean {
  if (p.kind !== "block_invoice" && p.kind !== "customer_message") return false;
  return /\b(refund|rembours|credit note|avoir)\b/i.test(`${p.title} ${p.why}`);
}

export function actionForProposalKind(kind: ProposalKind, isRefund = false): Action {
  if (isRefund) return "refund_decide";
  switch (kind) {
    case "cancel_visit":
    case "close_job":
    case "order_part":
      return "visit_decide";
    case "block_invoice":
    case "draft_invoice":
      return "billing_correct";
    case "customer_message":
      return "reminder_decide";
    case "draft_quote":
    case "warranty_claim":
      return "quote_decide";
  }
}

export function actionForProposal(p: Pick<Proposal, "kind" | "title" | "why">): Action {
  return actionForProposalKind(p.kind, isRefundProposal(p));
}

export function effectiveBranch(p: Pick<Proposal, "owner" | "threadId">, fallbackBranch: Agency | undefined, settings: Settings): Agency | "all" {
  // Respect brain routing setting when Lyon disputes are reassigned to Paris accounting.
  if (fallbackBranch === "Vénissieux" && settings.lyonDisputes === "Paris" && /dispute|litige|avoir|rembours/i.test(p.owner?.name ?? "")) {
    return "Gennevilliers";
  }
  return fallbackBranch ?? "all";
}

export function isValidAutonomy(v: unknown): v is AutonomyMode {
  return v === "supervised" || v === "draft_only" || v === "auto_low_risk";
}
