import { z } from "zod";
import { decide, getJob, getQueue } from "@/lib/engine";
import { CASE_BY_ID, CASE_IDS } from "@/lib/agent/data";
import { actionForProposal, effectiveBranch } from "@/lib/access/policy";
import { attachSessionCookies, enforcePermission, readSession, rejectForgedSession } from "@/lib/access/server";
import { appendAudit, getBrainState, getDecision, saveDecision } from "@/lib/db/index";
import { getInvoice, issueDelivery, issueInvoice } from "@/lib/approved-files";
import { releaseReply, resolveReply } from "@/lib/reply-document";
import { verifyProposal } from "@/lib/sign";
import type { Agency } from "@/lib/types";
import { fail, guard, ok, readJson, zodMessage } from "../_util";

const Evidence = z.object({ file: z.string().max(200), rowId: z.string().max(200), date: z.string().max(40).optional(), quote: z.string().max(2000) });
const Line = z.object({ label: z.string().max(300), qty: z.number(), unitHt: z.number(), totalHt: z.number(), coveredBy: z.string().max(300).optional() });
const Proposal = z.object({
  id: z.string().max(100), threadId: z.string().max(40),
  kind: z.enum(["cancel_visit", "close_job", "draft_invoice", "block_invoice", "draft_quote", "warranty_claim", "customer_message", "order_part"]),
  title: z.string().max(500), why: z.string().max(2000),
  rule: z.object({ id: z.string().max(100), text: z.string().max(2000) }),
  evidence: z.array(Evidence).max(20), needsApproval: z.boolean(),
  owner: z.object({ role: z.string().max(200), name: z.string().max(200) }),
  lines: z.array(Line).max(30).optional(), amountHt: z.number().optional(), message: z.string().max(2000).optional(),
  signature: z.string().max(128),
}).strict();
const Body = z.object({
  proposal: Proposal,
  decision: z.enum(["approve", "reject"]),
  // Accepted for backwards compatibility; ignored for permissions (server trusts ONLY the signed httpOnly cookie).
  actor: z.string().trim().min(1).max(80).optional(),
  room: z.string().regex(/^[0-9a-f]{32}$/).optional(),
  invoice: z.string().regex(/^[0-9a-f]{48}$/).optional(),
  seen: z.array(z.string().max(100)).max(2500).optional(),
}).strict();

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

const check = guard(90);
export async function POST(req: Request) {
  const error = check();
  if (error) return error;
  const session = readSession(req);
  if (session.forged) return rejectForgedSession(session, "decide");

  let raw: unknown;
  try { raw = await readJson(req, 100_000); } catch { return fail("Unreadable request."); }
  const p = Body.safeParse(raw);
  if (!p.success) return fail(zodMessage(p.error));

  const brain = getBrainState(session.workspaceId);
  const { proposal, decision, room, invoice } = p.data;
  const rawBranch = resolveBranch(proposal.threadId, proposal.owner.name);
  const branch = effectiveBranch(proposal, rawBranch, brain.settings);
  const action = actionForProposal(proposal);
  const assignedTechId = getJob(proposal.threadId)?.technician.id;

  const gate = enforcePermission(
    session,
    action,
    { branch, amountHt: proposal.amountHt ?? 0, assignedTechId, settings: brain.settings },
    { threadId: proposal.threadId, proposalId: proposal.id, ruleId: proposal.rule.id },
  );
  if (!gate.ok) return gate.response;

  const document = decision === "approve" && proposal.kind === "customer_message"
    && proposal.message && CASE_IDS.has(proposal.threadId) && verifyProposal(proposal)
    ? resolveReply(proposal) : null;
  if (document && !document.ok) return attachSessionCookies(fail(document.message, 422), session.workspaceId, session.actor.id);
  if (invoice && (!document || getInvoice(invoice)?.proposal.threadId !== proposal.threadId)) {
    return attachSessionCookies(fail("Invoice expired or unrelated to this case.", 422), session.workspaceId, session.actor.id);
  }

  const already = getDecision(session.workspaceId, proposal.id);
  const seen = already ? [proposal.id] : [];
  const entry = decide(
    { proposal, decision, actor: session.actor.name, seen, skipGlobalReplay: true },
    brain.settings,
  );
  if (entry.action === "approved" || entry.action === "rejected") {
    const inserted = saveDecision(
      session.workspaceId,
      proposal,
      decision,
      session.actor,
      branch === "all" ? null : branch,
      entry.at,
    );
    if (!inserted) {
      const dupEntry = {
        ...entry,
        action: "duplicate_blocked" as const,
        summary: `Already decided: "${proposal.title}". Duplicate decision refused.`,
      };
      const row = appendAudit(session.workspaceId, dupEntry, { actorId: session.actor.id, actorRole: session.actor.role });
      return attachSessionCookies(ok(row), session.workspaceId, session.actor.id);
    }
  }
  const row = appendAudit(session.workspaceId, entry, { actorId: session.actor.id, actorRole: session.actor.role });
  if (entry.action !== "approved") {
    return attachSessionCookies(ok(row), session.workspaceId, session.actor.id);
  }
  if (document?.ok) {
    const approved = releaseReply(proposal, document);
    if (room) approved.delivery = issueDelivery(approved.release, entry.at, room, invoice);
    return attachSessionCookies(ok({ ...row, document: approved }), session.workspaceId, session.actor.id);
  }
  return attachSessionCookies(ok({ ...row, invoice: issueInvoice(proposal, entry.at) }), session.workspaceId, session.actor.id);
}
