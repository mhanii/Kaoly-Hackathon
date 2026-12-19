import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import queueRows from "@/brevane/queue.json";
import { CASE_BY_ID } from "@/lib/agent/data";
import { actionForProposal, effectiveBranch } from "@/lib/access/policy";
import {
  attachSessionCookies,
  enforcePermission,
  readSession,
  rejectForgedSession,
} from "@/lib/access/server";
import { appendAudit, getBrainState, getDecision } from "@/lib/db/index";
import { getJob, getQueue } from "@/lib/engine";
import { syncApprovedProposalToOdoo, type OdooCustomerInput } from "@/lib/connectors/odoo";
import { canonical, sha } from "@/lib/sign";
import type { Agency } from "@/lib/types";
import { fail, guard, readJson, zodMessage } from "../_util";

const ALLOWED_ODOO_KINDS = new Set([
  "block_invoice",
  "draft_invoice",
  "draft_quote",
  "cancel_visit",
]);

const Evidence = z.object({
  file: z.string().max(200),
  rowId: z.string().max(200),
  date: z.string().max(40).optional(),
  quote: z.string().max(2000),
});
const Line = z.object({
  label: z.string().max(300),
  qty: z.number(),
  unitHt: z.number(),
  totalHt: z.number(),
  coveredBy: z.string().max(300).optional(),
});
const Proposal = z.object({
  id: z.string().max(100),
  threadId: z.string().max(40),
  kind: z.enum([
    "cancel_visit",
    "close_job",
    "draft_invoice",
    "block_invoice",
    "draft_quote",
    "warranty_claim",
    "customer_message",
    "order_part",
  ]),
  title: z.string().max(500),
  why: z.string().max(2000),
  rule: z.object({ id: z.string().max(100), text: z.string().max(2000) }),
  evidence: z.array(Evidence).max(20),
  needsApproval: z.boolean(),
  owner: z.object({ role: z.string().max(200), name: z.string().max(200) }),
  lines: z.array(Line).max(30).optional(),
  amountHt: z.number().optional(),
  message: z.string().max(2000).optional(),
  signature: z.string().max(128),
}).strict();

const AuditProof = z.object({
  id: z.string().trim().min(1).max(100),
  action: z.literal("approved"),
  proposalId: z.string().trim().min(1).max(100),
  threadId: z.string().trim().min(1).max(40),
  actor: z.string().trim().min(1).max(80),
  at: z.string().trim().min(1).max(60),
  inputHash: z.string().regex(/^[a-f0-9]{12}$/).optional(),
}).strict();

const Body = z.object({
  proposal: Proposal,
  decision: z.literal("approve"),
  auditEntry: AuditProof,
}).strict();

type QueueRow = { id: string; client: string; agency: Agency };
const QUEUE_MAP = new Map((queueRows as QueueRow[]).map((r) => [r.id, r]));

function resolveCustomer(threadId: string): OdooCustomerInput | null {
  const job = getJob(threadId);
  if (job) {
    return {
      name: job.client.name,
      ref: job.client.ref,
      city: job.client.city,
      agency: job.agency,
    };
  }
  const summary = CASE_BY_ID.get(threadId);
  if (summary) {
    return {
      name: summary.clientName,
      ref: summary.clientRef,
      agency: summary.agency,
    };
  }
  const row = QUEUE_MAP.get(threadId);
  if (row) {
    return {
      name: row.client,
      agency: row.agency,
    };
  }
  return null;
}

function resolveBranch(threadId: string, ownerName: string): Agency | undefined {
  const fromJob = getJob(threadId)?.agency;
  if (fromJob) return fromJob;
  const fromCase = CASE_BY_ID.get(threadId)?.agency;
  if (fromCase) return fromCase;
  if (threadId.startsWith("LY")) return "Vénissieux";
  if (threadId.startsWith("FA") || threadId.startsWith("INT-IDF")) return "Gennevilliers";
  for (const g of getQueue()) {
    const hit = g.cases.find((c) => c.id === threadId);
    if (hit) return hit.agency;
  }
  if (/lyon|v[ée]nissieux/i.test(ownerName)) return "Vénissieux";
  if (/paris|gennevilliers/i.test(ownerName)) return "Gennevilliers";
  return undefined;
}

const check = guard(60);

export async function POST(req: Request) {
  const error = check();
  if (error) return error;

  const session = readSession(req);
  if (session.forged) return rejectForgedSession(session, "odoo");

  let raw: unknown;
  try { raw = await readJson(req, 100_000); } catch { return fail("Unreadable request."); }

  const parsed = Body.safeParse(raw);
  if (!parsed.success) return fail(zodMessage(parsed.error));

  const { proposal, auditEntry } = parsed.data;
  if (!ALLOWED_ODOO_KINDS.has(proposal.kind)) {
    return attachSessionCookies(
      fail("Only invoice corrections, draft quotes, or visit cancellations can be sent to Odoo.", 403),
      session.workspaceId,
      session.actor.id,
    );
  }

  // Server checks role permission independently from the signed session cookie.
  const brain = getBrainState(session.workspaceId);
  const rawBranch = resolveBranch(proposal.threadId, proposal.owner.name);
  const branch = effectiveBranch(proposal, rawBranch, brain.settings);
  const action = actionForProposal(proposal);
  const assignedTechId = getJob(proposal.threadId)?.technician.id;
  const gate = enforcePermission(
    session,
    action,
    { branch, amountHt: proposal.amountHt ?? 0, assignedTechId, settings: brain.settings },
    { threadId: proposal.threadId, proposalId: proposal.id, ruleId: "ODOO-SYNC" },
  );
  if (!gate.ok) return gate.response;

  // Server verifies the approval actually exists in this workspace's SQLite decisions table.
  const stored = getDecision(session.workspaceId, proposal.id);
  const expectedHash = sha(canonical(proposal), 12);
  if (!stored || stored.decision !== "approve" || stored.proposalHash !== expectedHash) {
    return attachSessionCookies(
      NextResponse.json(
        {
          state: "blocked",
          proposalId: proposal.id,
          auditId: auditEntry.id,
          label: "Blocked before Odoo",
          detail: "No matching approval found in your workspace. Approve the proposal first.",
        },
        { status: 403, headers: { "cache-control": "no-store" } },
      ),
      session.workspaceId,
      session.actor.id,
    );
  }

  const customer = resolveCustomer(proposal.threadId);
  if (!customer) {
    return attachSessionCookies(
      fail("Unknown case: cannot create a draft in Odoo.", 404),
      session.workspaceId,
      session.actor.id,
    );
  }

  const result = await syncApprovedProposalToOdoo({
    proposal,
    approval: {
      ...auditEntry,
      actor: session.actor.name,
    },
    customer,
  });

  const summary =
    result.state === "created"
      ? `Odoo draft created${result.recordName ? ` (${result.recordName})` : ""} for ${proposal.threadId}.`
      : result.state === "already_exists"
        ? `Odoo draft already present${result.recordName ? ` (${result.recordName})` : ""} for ${proposal.threadId}.`
        : result.state === "unavailable"
          ? `Odoo not reachable for ${proposal.threadId}; approval kept.`
          : `Odoo sync ${result.state} for ${proposal.threadId}: ${result.label}.`;

  appendAudit(
    session.workspaceId,
    {
      id: `O-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
      at: new Date().toISOString(),
      threadId: proposal.threadId,
      actor: session.actor.name,
      action: result.state === "blocked" ? "invalid_blocked" : "read",
      proposalId: proposal.id,
      ruleId: "ODOO-DRAFT",
      summary,
    },
    { actorId: session.actor.id, actorRole: session.actor.role },
  );

  const status =
    result.state === "blocked" ? 403 :
    result.state === "unavailable" ? 503 :
    result.state === "error" ? 502 :
    200;

  return attachSessionCookies(
    NextResponse.json(result, {
      status,
      headers: { "cache-control": "no-store" },
    }),
    session.workspaceId,
    session.actor.id,
  );
}
