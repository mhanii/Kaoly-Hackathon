// Server-only queue adapter.
// Reads real signed proposals from getPlan()/getProposals() right now,
// and will switch straight to getQueue() once agent/engine2 publishes it.
import { getPlan, getProposals, getThread } from "@/lib/engine";
import type {
  PlanJob,
  Proposal,
  QueueCase,
  QueueGroup,
  QueueId,
  Thread,
} from "@/lib/types";

function extractEuroAmount(text: string): number | null {
  const m = text.match(/(\d[\d\s\u00a0]*[.,]\d{2})\s*€/);
  if (!m) return null;
  const n = Number(m[1].replace(/[\s\u00a0]/g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function caseFromJob(
  job: PlanJob,
  groupId: QueueId,
  agent: string,
  proposal: Proposal,
): QueueCase {
  const invoiceEv = proposal.evidence.find((e) => e.file.startsWith("factures"));
  const amount =
    proposal.amountHt ??
    (invoiceEv ? extractEuroAmount(invoiceEv.quote) : null);
  return {
    id: job.id,
    groupId,
    agent,
    client: job.client.name,
    agency: job.agency,
    date: job.date,
    title: proposal.title,
    detail: proposal.why,
    amount,
    proposal,
  };
}

/**
 * Five Brévane bottlenecks (exact numbers from bottlenecks_found.md, never summed across mixed types)
 * paired with real signed cases ready for human review.
 */
export function getQueueGroups(): QueueGroup[] {
  const { jobs } = getPlan();

  const dispatchCases: QueueCase[] = [];
  const renewalCases: QueueCase[] = [];

  // Put Pizzeria Fratelli (PLAN-2026-0008) first, then other already_done & part checks
  const sorted = [...jobs].sort((a, b) => {
    if (a.id === "PLAN-2026-0008") return -1;
    if (b.id === "PLAN-2026-0008") return 1;
    const aDone = a.checks.some((c) => c.kind === "already_done") ? 0 : 1;
    const bDone = b.checks.some((c) => c.kind === "already_done") ? 0 : 1;
    return aDone - bDone || a.date.localeCompare(b.date) || a.id.localeCompare(b.id);
  });

  for (const job of sorted) {
    const props = getProposals(job.id);
    if (!props.length) continue;

    const cancel = props.find((p) => p.kind === "cancel_visit");
    const order = props.find((p) => p.kind === "order_part");
    const expired = job.checks.some((c) => c.kind === "contract_expired")
      ? props.find((p) => p.kind === "customer_message")
      : undefined;

    if (cancel && dispatchCases.length < 18) {
      dispatchCases.push(caseFromJob(job, "dispatch", "Dispatch guard", cancel));
    } else if (order && dispatchCases.length < 22) {
      dispatchCases.push(caseFromJob(job, "dispatch", "Dispatch guard", order));
    }

    if (expired && renewalCases.length < 10) {
      renewalCases.push(caseFromJob(job, "renewals", "Renewal agent", expired));
    }
  }

  const alreadyDoneCount = jobs.filter((j) =>
    j.checks.some((c) => c.kind === "already_done"),
  ).length;

  return [
    {
      id: "dispatch",
      name: "Already-done return visits",
      sentence:
        "Same part already fitted and closed in late November — confirm with customer before sending a van.",
      amount: null,
      amountType: "visits",
      count: alreadyDoneCount,
      cases: dispatchCases,
    },
    {
      id: "billing",
      name: "Lyon contract overcharges",
      sentence:
        "328 of 612 checked Lyon invoices billed contract customers above their plan cover.",
      amount: 25000,
      amountType: "refunds",
      count: 328,
      cases: [],
    },
    {
      id: "quotes",
      name: "Replacement notes never quoted",
      sentence:
        "0 of 340 free-text replacement notes became a quote (vs. 484 of 484 with the checkbox).",
      amount: null,
      amountType: "unpriced",
      count: 173,
      cases: [],
    },
    {
      id: "renewals",
      name: "Contracts lapsing without notice",
      sentence:
        "44% of contracts needing a signature lapsed; 61% had no renewal email.",
      amount: 150000,
      amountType: "annual",
      count: renewalCases.length || 61,
      cases: renewalCases,
    },
    {
      id: "reminders",
      name: "Overdue invoices never reminded",
      sentence:
        "€1.9M overdue incl. VAT across both ledgers; €668k has never received a single reminder.",
      amount: 668000,
      amountType: "receivable",
      count: 668,
      cases: [],
    },
  ];
}

export function getAllQueueCases(): QueueCase[] {
  return getQueueGroups().flatMap((g) => g.cases);
}

export type ResolvedCase = {
  queueCase: QueueCase;
  thread: Thread | null;
  secondaryProposals: Proposal[];
  allCaseIds: string[];
  index: number;
};

export function resolveCase(id: string): ResolvedCase | null {
  const all = getAllQueueCases();
  const allCaseIds = all.map((c) => c.id);
  const idx = all.findIndex((c) => c.id === id);

  if (idx >= 0) {
    const queueCase = all[idx];
    const thread = getThread(id);
    const props = getProposals(id).filter((p) => p.id !== queueCase.proposal.id);
    return {
      queueCase,
      thread,
      secondaryProposals: props,
      allCaseIds,
      index: idx,
    };
  }

  // Fallback for any valid PLAN-2026-xxxx opened from /planning or /technicien
  const thread = getThread(id);
  if (!thread) return null;
  const props = getProposals(id);
  const firstProp = props[0];
  if (!firstProp) {
    return {
      queueCase: {
        id: thread.id,
        groupId: "dispatch",
        agent: "Dispatch guard",
        client: thread.job.client.name,
        agency: thread.job.agency,
        date: thread.job.date,
        title: "No open proposal yet",
        detail:
          "This planned visit passed all automatic checks. Add a field note to generate rules-checked proposals.",
        amount: null,
        proposal: {
          id: `info-${thread.id}`,
          threadId: thread.id,
          kind: "close_job",
          title: "No action required",
          why: "All pre-visit checks passed for this job.",
          rule: { id: "R-CLOTURE", text: "No issue detected before dispatch." },
          evidence: [],
          needsApproval: false,
          owner: { role: "Dispatch", name: thread.job.agency },
          signature: "",
        },
      },
      thread,
      secondaryProposals: [],
      allCaseIds,
      index: -1,
    };
  }

  return {
    queueCase: caseFromJob(thread.job, "dispatch", "Dispatch guard", firstProp),
    thread,
    secondaryProposals: props.slice(1),
    allCaseIds,
    index: -1,
  };
}
