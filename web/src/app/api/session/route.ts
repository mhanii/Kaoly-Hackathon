// Demo person picker ("acting as", NOT a login). Sets signed httpOnly workspace + actor cookies.
import { z } from "zod";
import { randomUUID } from "node:crypto";
import {
  PERMISSIONS,
  RULE_OWNERS,
  type AutonomyMode,
} from "@/lib/access/policy";
import {
  attachSessionCookies,
  enforcePermission,
  readSession,
  rejectForgedSession,
} from "@/lib/access/server";
import {
  appendAudit,
  getBrainState,
  getPersonById,
  listAudit,
  listDecisions,
  listPeople,
  listWorkspaceAnswers,
  resetWorkspaceState,
  setWorkspaceAutonomy,
  verifyAuditChain,
} from "@/lib/db/index";
import { fail, guard, ok, readJson, zodMessage } from "../_util";

const Body = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("switch"), actorId: z.string().trim().min(1).max(40) }).strict(),
  z.object({ kind: z.literal("autonomy"), autonomy: z.enum(["supervised", "draft_only", "auto_low_risk"]) }).strict(),
  z.object({ kind: z.literal("reset_workspace") }).strict(),
]);

// Also accept compact shorthand payloads `{ actorId }` or `{ autonomy }` or `{ action: "reset_workspace" }` for product ergonomics.
const CompactBody = z.union([
  Body,
  z.object({ actorId: z.string().trim().min(1).max(40) }).strict().transform((v) => ({ kind: "switch" as const, actorId: v.actorId })),
  z.object({ autonomy: z.enum(["supervised", "draft_only", "auto_low_risk"]) }).strict().transform((v) => ({ kind: "autonomy" as const, autonomy: v.autonomy })),
  z.object({ action: z.literal("reset_workspace") }).strict().transform(() => ({ kind: "reset_workspace" as const })),
]);

const check = guard(120);

export function GET(req: Request) {
  const err = check();
  if (err) return err;
  const session = readSession(req);
  const brain = getBrainState(session.workspaceId);
  const auditCheck = verifyAuditChain(session.workspaceId);
  const res = ok({
    actor: session.actor,
    workspaceId: session.workspaceId,
    autonomy: session.autonomy,
    people: listPeople(),
    permissions: PERMISSIONS,
    ruleOwners: RULE_OWNERS,
    demoSwitch: true,
    auditOk: auditCheck.ok,
    auditCount: auditCheck.count,
    decisions: listDecisions(session.workspaceId),
    humanAnswers: listWorkspaceAnswers(session.workspaceId),
    audit: listAudit(session.workspaceId, 200),
    brain,
    ...(session.forged ? { warning: "Previous session cookie was invalid and has been reset." } : {}),
  });
  return attachSessionCookies(res, session.workspaceId, session.actor.id);
}

export async function POST(req: Request) {
  const err = check();
  if (err) return err;
  const session = readSession(req);
  if (session.forged) return rejectForgedSession(session, "session");
  let raw: unknown;
  try { raw = await readJson(req, 4096); } catch { return fail("Unreadable request."); }
  const parsed = CompactBody.safeParse(raw);
  if (!parsed.success) return fail(zodMessage(parsed.error));
  const body = parsed.data;

  if (body.kind === "switch") {
    const next = getPersonById(body.actorId);
    if (!next) return fail("Unknown person.", 404);
    appendAudit(
      session.workspaceId,
      {
        id: `S-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
        at: new Date().toISOString(),
        threadId: "session",
        actor: next.name,
        action: "read",
        summary: `Demo switch: acting as ${next.name} (${next.role}${next.branch === "all" ? "" : ", " + next.branch}). Not a login.`,
        ruleId: "DEMO-SWITCH",
      },
      { actorId: next.id, actorRole: next.role },
    );
    const auditCheck = verifyAuditChain(session.workspaceId);
    const res = ok({
      actor: next,
      workspaceId: session.workspaceId,
      autonomy: session.autonomy,
      demoSwitch: true,
      auditOk: auditCheck.ok,
      auditCount: auditCheck.count,
    });
    return attachSessionCookies(res, session.workspaceId, next.id);
  }

  if (body.kind === "autonomy") {
    const gate = enforcePermission(session, "set_autonomy", {}, { threadId: "session", ruleId: "RBAC-AUTONOMY" });
    if (!gate.ok) return gate.response;
    const mode: AutonomyMode = body.autonomy;
    setWorkspaceAutonomy(session.workspaceId, mode);
    const entry = appendAudit(
      session.workspaceId,
      {
        id: `S-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
        at: new Date().toISOString(),
        threadId: "session",
        actor: session.actor.name,
        action: "approved",
        summary: `Agent autonomy set to ${mode}.`,
        ruleId: "B-autonomy",
      },
      { actorId: session.actor.id, actorRole: session.actor.role },
    );
    const auditCheck = verifyAuditChain(session.workspaceId);
    const res = ok({
      autonomy: mode,
      workspaceId: session.workspaceId,
      entry,
      auditOk: auditCheck.ok,
      auditCount: auditCheck.count,
    });
    return attachSessionCookies(res, session.workspaceId, session.actor.id);
  }

  // reset_workspace: resets this visitor's own sandbox workspace only (audit stays append-only).
  resetWorkspaceState(session.workspaceId);
  const entry = appendAudit(
    session.workspaceId,
    {
      id: `S-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
      at: new Date().toISOString(),
      threadId: "session",
      actor: session.actor.name,
      action: "approved",
      summary: "Demo workspace reset (decisions, rules and human answers cleared; audit preserved).",
      ruleId: "DEMO-RESET",
    },
    { actorId: session.actor.id, actorRole: session.actor.role },
  );
  const auditCheck = verifyAuditChain(session.workspaceId);
  const res = ok({
    ok: true,
    workspaceId: session.workspaceId,
    autonomy: "supervised" as AutonomyMode,
    entry,
    auditOk: auditCheck.ok,
    auditCount: auditCheck.count,
  });
  return attachSessionCookies(res, session.workspaceId, session.actor.id);
}
