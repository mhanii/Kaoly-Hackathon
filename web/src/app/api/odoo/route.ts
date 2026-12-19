import { z } from "zod";
import queueRows from "@/brevane/queue.json";
import { getJob } from "@/lib/engine";
import { syncApprovedProposalToOdoo, type OdooCustomerInput } from "@/lib/connectors/odoo";
import { NextResponse } from "next/server";
import { fail, guard, readJson, zodMessage } from "../_util";
import type { Agency } from "@/lib/types";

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
  const row = QUEUE_MAP.get(threadId);
  if (row) {
    return {
      name: row.client,
      agency: row.agency,
    };
  }
  return null;
}

const check = guard(60);

export async function POST(req: Request) {
  const error = check();
  if (error) return error;

  let raw: unknown;
  try { raw = await readJson(req, 100_000); } catch { return fail("Requête illisible."); }

  const parsed = Body.safeParse(raw);
  if (!parsed.success) return fail(zodMessage(parsed.error));

  const { proposal, auditEntry } = parsed.data;
  const customer = resolveCustomer(proposal.threadId);
  if (!customer) {
    return fail("Dossier inconnu : impossible d'écrire dans Odoo.", 404);
  }

  const result = await syncApprovedProposalToOdoo({
    proposal,
    approval: auditEntry,
    customer,
  });

  const status =
    result.state === "blocked" ? 403 :
    result.state === "unavailable" ? 503 :
    result.state === "error" ? 502 :
    200;

  return NextResponse.json(result, {
    status,
    headers: { "cache-control": "no-store" },
  });
}
