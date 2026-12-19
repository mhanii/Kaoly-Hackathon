import { randomUUID } from "node:crypto";
import { z } from "zod";
import { guard, fail, ok, readJson } from "../_util";
import { getQueue, decide } from "@/lib/engine";
import { sealPolicy, openPolicy, sha } from "@/lib/sign";
import {
  attachSessionCookies,
  enforcePermission,
  readSession,
  rejectForgedSession,
} from "@/lib/access/server";
import { appendAudit, getBrainState, getDecision, saveDecision } from "@/lib/db/index";
import {
  agents,
  cap,
  holdMs,
  previewAutonomy,
  type Control,
  type Grants,
} from "@/lib/autonomy";
import type { AuditEntry, QueueId } from "@/lib/types";

const grant = z
  .object({
    mode: z.enum(["auto", "ask", "off"]),
    limit: z.number().int().min(1).max(1_000_000),
  })
  .strict();
const seen = z.array(z.string().max(100)).max(2500);
const request = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("preview"),
      agent: z.enum(agents),
      grant,
      seen,
    })
    .strict(),
  z
    .object({ action: z.literal("apply"), token: z.string().max(2000), seen })
    .strict(),
  z
    .object({ action: z.literal("release"), version: z.number().int(), seen })
    .strict(),
  z.object({ action: z.literal("stop") }).strict(),
]);
const permit = z
  .object({
    scope: z.string(),
    version: z.number(),
    expires: z.number(),
    agent: z.enum(agents),
    grant,
    digest: z.string(),
  })
  .strict();
const check = guard(90);
type AutonomyState = {
  version: number;
  grants: Grants;
  approved: Set<string>;
  day: string;
  used: number;
  until: number;
  hold?: { ids: string[]; at: number; brain: number };
};
const root = globalThis as typeof globalThis & {
  __autonomy?: Map<string, AutonomyState>;
};
const sessions = (root.__autonomy ??= new Map());
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(
    new Date(),
  );

function getWorkspaceAutonomy(workspaceId: string): AutonomyState {
  const now = Date.now();
  for (const [id, s] of sessions) if (s.until <= now) sessions.delete(id);
  let s = sessions.get(workspaceId);
  if (!s) {
    if (sessions.size >= 500) sessions.delete(sessions.keys().next().value!);
    s = {
      version: 1,
      grants: {},
      approved: new Set(),
      day: today(),
      used: 0,
      until: now + 7200000,
    };
    sessions.set(workspaceId, s);
  }
  if (s.day !== today()) {
    s.day = today();
    s.used = 0;
  }
  return s;
}

function state(s: AutonomyState): Control {
  return {
    version: s.version,
    grants: s.grants,
    held: s.hold?.ids ?? [],
    remainingMs: Math.max(0, (s.hold?.at ?? 0) - Date.now()),
    used: s.used,
  };
}

function buildLog(actorName: string, summary: string): AuditEntry {
  return {
    id: "B-" + randomUUID(),
    threadId: "brain",
    actor: actorName,
    at: new Date().toISOString(),
    ruleId: "B-autonomy",
    summary,
    action: "approved",
  };
}

export async function GET(req: Request) {
  const error = check();
  if (error) return error;
  const session = readSession(req);
  if (session.forged) return rejectForgedSession(session, "autonomy");
  const s = getWorkspaceAutonomy(session.workspaceId);
  return attachSessionCookies(
    ok({ state: state(s) }),
    session.workspaceId,
    session.actor.id,
  );
}

export async function POST(req: Request) {
  const error = check();
  if (error) return error;
  if (
    req.headers.get("sec-fetch-site") === "cross-site" ||
    !req.headers.get("content-type")?.startsWith("application/json")
  ) {
    return fail("Invalid origin or format.", 403);
  }
  const session = readSession(req);
  if (session.forged) return rejectForgedSession(session, "autonomy");

  const input = request.safeParse(
    await readJson(req, 100000).catch(() => null),
  );
  if (!input.success) return fail("Invalid request.");
  const body = input.data;
  const brain = getBrainState(session.workspaceId);

  // Director-only guard on all autonomy changes (server rule wins over UI).
  const gate = enforcePermission(
    session,
    "set_autonomy",
    { settings: brain.settings },
    { threadId: "brain", ruleId: "B-autonomy" },
  );
  if (!gate.ok) return gate.response;

  const scope = session.workspaceId;
  const s = getWorkspaceAutonomy(scope);

  if (body.action === "stop") {
    s.hold = undefined;
    for (const agent of agents) {
      if (s.grants[agent]?.mode === "auto") {
        s.grants[agent] = { ...s.grants[agent]!, mode: "ask" };
      }
    }
    s.version++;
    const entry = appendAudit(
      scope,
      buildLog(session.actor.name, "Automatic drafts stopped · manual review restored"),
      { actorId: session.actor.id, actorRole: session.actor.role },
    );
    return attachSessionCookies(
      ok({ state: state(s), entries: [entry] }),
      scope,
      session.actor.id,
    );
  }

  const queue = (id: QueueId) =>
    getQueue(brain.settings).find((g) => g.id === id)!.cases;
  const skipped = new Set([...body.seen, ...s.approved]);
  const conflict = () => fail("Preview expired. Please check the rules.", 409);

  if (body.action === "release") {
    if (!s.hold || s.version !== body.version || Date.now() < s.hold.at) {
      return conflict();
    }
    const hold = s.hold;
    s.hold = undefined;
    s.version++;
    const policy = s.grants.reminders;
    const entries: AuditEntry[] = [];
    if (
      policy?.mode === "auto" &&
      hold.brain === brain.version &&
      Date.now() - hold.at < 300000
    ) {
      const items = queue("reminders");
      const fresh = previewAutonomy(items, policy, skipped, s.used).automatic;
      for (const id of hold.ids) {
        if (!fresh.includes(id) || s.used >= cap) continue;
        const proposal = items.find((c) => c.id === id)!.proposal;
        const already = getDecision(scope, proposal.id);
        const entry = decide(
          {
            proposal,
            actor: "Reminder agent",
            seen: already ? [proposal.id, ...skipped] : [...skipped],
            decision: "approve",
            skipGlobalReplay: true,
          },
          brain.settings,
        );
        if (entry.action === "approved") {
          const inserted = saveDecision(
            scope,
            proposal,
            "approve",
            session.actor,
            null,
            entry.at,
          );
          if (inserted) {
            s.used++;
            s.approved.add(proposal.id);
            skipped.add(proposal.id);
          }
        }
        entries.push(
          appendAudit(scope, entry, {
            actorId: "AG-CHURRO",
            actorRole: "agent",
          }),
        );
      }
    }
    if (!entries.length) {
      entries.push(
        appendAudit(
          scope,
          buildLog(session.actor.name, "Hold cancelled · no eligible draft"),
          { actorId: session.actor.id, actorRole: session.actor.role },
        ),
      );
    }
    return attachSessionCookies(
      ok({ state: state(s), entries }),
      scope,
      session.actor.id,
    );
  }

  if (s.hold) return conflict();
  const parsed =
    body.action === "apply" ? permit.safeParse(openPolicy(body.token)) : null;
  const change = body.action === "preview" ? body : parsed?.data;
  if (!change) return conflict();
  const { agent, grant } = change;
  const list = previewAutonomy(queue(agent), grant, skipped, s.used);
  const digest = sha(JSON.stringify([brain.version, list]), 32);
  if (body.action === "preview") {
    const token = sealPolicy({
      scope,
      version: s.version,
      agent,
      grant,
      digest,
      expires: Date.now() + 300000,
    });
    return attachSessionCookies(
      ok({ state: state(s), preview: { ...list, token } }),
      scope,
      session.actor.id,
    );
  }
  const verified = parsed?.data;
  if (
    !verified ||
    verified.scope !== scope ||
    verified.version !== s.version ||
    verified.expires < Date.now() ||
    verified.digest !== digest
  ) {
    return conflict();
  }
  s.grants[agent] = grant;
  s.version++;
  if (list.automatic.length) {
    s.hold = {
      ids: list.automatic,
      at: Date.now() + holdMs,
      brain: brain.version,
    };
  }
  const entry = appendAudit(
    scope,
    buildLog(
      session.actor.name,
      `${agent} · ${grant.mode}${grant.mode === "auto" ? ` < €${grant.limit} · ${list.automatic.length} held` : ""}`,
    ),
    { actorId: session.actor.id, actorRole: session.actor.role },
  );
  return attachSessionCookies(
    ok({ state: state(s), entries: [entry] }),
    scope,
    session.actor.id,
  );
}
