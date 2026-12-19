import { chatWithBrain } from "@/lib/brain-agent";
import { z } from "zod";
import { apply, changeSchema, initial, preview, undo, type Brain, type Change } from "@/lib/brain";
import { brainCookie, cookieName } from "@/lib/policy";
import { attachSessionCookies, enforcePermission, readSession, rejectForgedSession } from "@/lib/access/server";
import { appendAudit, getBrainState, resetBrainVersions, saveBrainVersion } from "@/lib/db/index";
import { sealPolicy, openPolicy, sha } from "@/lib/sign";
import { fail, guard, ok, readJson } from "../_util";
import type { AuditEntry } from "@/lib/types";
import { getQueue } from "@/lib/engine";
import { roleToTitle } from "@/lib/access/policy";

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("interpret"), text: z.string().trim().min(1).max(500),
    messages: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(1000) }).strict()).max(6).optional(),
  }).strict(),
  z.object({ action: z.literal("apply"), token: z.string().max(2048) }).strict(),
  z.object({ action: z.literal("undo"), version: z.number().int().positive() }).strict(),
  z.object({ action: z.literal("reset") }).strict(),
]);
const Grant = z.object({
  base: z.string(),
  change: changeSchema,
  proposedBy: z.string().max(80).optional(),
  expires: z.number(),
}).strict();
const check = guard(60);
const fingerprint = (state: Brain) => sha(brainCookie(state), 32);
const conflict = () => fail("This rule changed. Review the latest version.", 409);

export function GET(req: Request) {
  const err = check();
  if (err) return err;
  const session = readSession(req);
  const state = getBrainState(session.workspaceId);
  const res = ok({ state });
  res.cookies.set(cookieName, brainCookie(state), { sameSite: "lax", httpOnly: true, path: "/" });
  return attachSessionCookies(res, session.workspaceId, session.actor.id);
}

function save(workspaceId: string, actorId: string, state: Brain, entry?: AuditEntry) {
  const res = ok({ state, entry });
  res.cookies.set(cookieName, brainCookie(state), { sameSite: "lax", httpOnly: true, path: "/" });
  return attachSessionCookies(res, workspaceId, actorId);
}

function buildEntry(state: Brain, actorName: string, change: Change, action: AuditEntry["action"], undone = false): AuditEntry {
  const at = new Date().toISOString();
  const version = action === "approved" ? state.version + 1 : state.version;
  const label = { approvalLimit: "CFO approval (€)", reminderDays: "Reminder (days)", renewalDays: "Renewal (days)", lyonDisputes: "Lyon disputes" }[change.key];
  return {
    id: "B-" + sha(at + Math.random()),
    threadId: "brain",
    at,
    actor: actorName,
    action,
    ruleId: "B-" + change.key,
    summary: `${undone ? "Undo · " : ""}v${version} · ${label} · ${state.settings[change.key]} → ${change.value}`,
  };
}

export async function POST(req: Request) {
  const error = check();
  if (error) return error;
  if (req.headers.get("sec-fetch-site") === "cross-site" || !req.headers.get("content-type")?.startsWith("application/json"))
    return fail("Invalid origin or format.", 403);
  const session = readSession(req);
  if (session.forged) return rejectForgedSession(session, "brain");

  const input = Body.safeParse(await readJson(req, 16384).catch(() => null));
  if (!input.success) return fail("Invalid change request.");
  const body = input.data;
  const state = getBrainState(session.workspaceId);

  if (body.action === "reset") {
    const gate = enforcePermission(
      session,
      "brain_approve",
      { brainChange: { key: "approvalLimit", value: initial.settings.approvalLimit }, settings: state.settings },
      { threadId: "brain", ruleId: "B-reset" },
    );
    if (!gate.ok) return gate.response;
    resetBrainVersions(session.workspaceId);
    const entry = appendAudit(
      session.workspaceId,
      {
        id: "B-" + sha(Date.now() + String(Math.random())),
        threadId: "brain",
        at: new Date().toISOString(),
        actor: session.actor.name,
        action: "approved",
        ruleId: "B-reset",
        summary: "Company brain reset to defaults.",
      },
      { actorId: session.actor.id, actorRole: session.actor.role },
    );
    const res = save(session.workspaceId, session.actor.id, initial, entry);
    res.headers.append("set-cookie", "churro-coverage=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    res.headers.append("set-cookie", "churro-autonomy=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    return res;
  }

  if (body.action === "interpret") {
    // Anyone (including agents) may propose a rule change; only the rule owner may approve.
    let response: Awaited<ReturnType<typeof chatWithBrain>>;
    try {
      const groups = session.actor.role === "director" || session.actor.role === "cfo" ? getQueue(state.settings) : [];
      response = await chatWithBrain(body.text, state.settings, {
        title: roleToTitle(session.actor.role),
        messages: body.messages,
        facts: groups.map(group => ({
          rowId: "QUEUE-" + group.id, file: "queue_summary", branch: "Shared" as const,
          label: `${group.name}: ${group.count} cases`, quote: group.sentence,
          fields: { count: group.count, amount: group.amount, amountType: group.amountType },
        })),
      });
    } catch {
      return fail("Churro could not finish this request. Please try again.", 503);
    }
    const { reading, readBy, model, answer, checks } = response;
    if (reading.kind !== "change") {
      return attachSessionCookies(ok({ state, ...reading, readBy, model, answer, checks }), session.workspaceId, session.actor.id);
    }
    const { change } = reading;
    const token = sealPolicy({
      base: fingerprint(state),
      change,
      proposedBy: session.actor.id,
      expires: Date.now() + 600000,
    });
    const entry = appendAudit(
      session.workspaceId,
      { ...buildEntry(state, session.actor.name, change, "proposed"), ...(model ? { model } : {}) },
      { actorId: session.actor.id, actorRole: session.actor.role },
    );
    return attachSessionCookies(ok({ kind: "change", state, preview: preview(change, state), token, entry, readBy, model, answer, checks }), session.workspaceId, session.actor.id);
  }

  if (body.action === "undo") {
    if (state.version !== body.version || !state.history.length) return conflict();
    const prev = state.history[0].previous;
    const gate = enforcePermission(
      session,
      "brain_approve",
      { brainChange: prev, settings: state.settings },
      { threadId: "brain", ruleId: `B-${prev.key}` },
    );
    if (!gate.ok) return gate.response;
    const next = undo(state);
    saveBrainVersion(session.workspaceId, next, {
      proposedBy: session.actor.id,
      approvedBy: session.actor.id,
      key: prev.key,
      previousValue: state.settings[prev.key],
      newValue: prev.value,
      undone: true,
    });
    const entry = appendAudit(
      session.workspaceId,
      buildEntry(state, session.actor.name, prev, "approved", true),
      { actorId: session.actor.id, actorRole: session.actor.role },
    );
    return save(session.workspaceId, session.actor.id, next, entry);
  }

  const grant = Grant.safeParse(openPolicy(body.token));
  if (!grant.success || grant.data.expires < Date.now() || grant.data.base !== fingerprint(state)) return conflict();
  const gate = enforcePermission(
    session,
    "brain_approve",
    { brainChange: grant.data.change, proposedById: grant.data.proposedBy, settings: state.settings },
    { threadId: "brain", ruleId: `B-${grant.data.change.key}` },
  );
  if (!gate.ok) return gate.response;

  const next = apply(state, grant.data.change);
  saveBrainVersion(session.workspaceId, next, {
    proposedBy: grant.data.proposedBy ?? null,
    approvedBy: session.actor.id,
    key: grant.data.change.key,
    previousValue: state.settings[grant.data.change.key],
    newValue: grant.data.change.value,
  });
  const entry = appendAudit(
    session.workspaceId,
    buildEntry(state, session.actor.name, grant.data.change, "approved"),
    { actorId: session.actor.id, actorRole: session.actor.role },
  );
  return save(session.workspaceId, session.actor.id, next, entry);
}
