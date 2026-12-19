// Server-only session cookies (signed HMAC, httpOnly), workspace isolation, and audit-logged RBAC enforcement.
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { signingReady } from "../sign.ts";
import { appendAudit, ensureWorkspace, getBrainState, getPersonById } from "../db/index.ts";
import {
  DEFAULT_ACTOR_ID,
  PEOPLE_BY_ID,
  checkPermission,
  type Action,
  type AutonomyMode,
  type PermissionContext,
  type PermissionDecision,
  type Person,
} from "./policy.ts";
import type { AuditEntry } from "../types.ts";

export const WS_COOKIE = "lefil-ws";
export const ACTOR_COOKIE = "lefil-actor";

const g = globalThis as unknown as { __churroSessionFallback?: string };
function sessionSecret(): string {
  if (!signingReady()) throw new Error("Signature indisponible.");
  const env = process.env.SIGNING_SECRET;
  if (env && env.length >= 16) return env;
  // Share process secret with sign.ts if available so cookies survive module reloads.
  const shared = (globalThis as unknown as { __lefilSecret?: string }).__lefilSecret;
  if (shared) return shared;
  g.__churroSessionFallback ??= randomUUID() + randomUUID();
  return g.__churroSessionFallback;
}

function seal(domain: string, value: unknown): string {
  const payload = Buffer.from(JSON.stringify(value)).toString("base64url");
  const mac = createHmac("sha256", sessionSecret()).update(`${domain}:${payload}`).digest("base64url");
  return `${payload}.${mac}`;
}

function open(domain: string, token: string): unknown | null {
  if (!signingReady() || !token || token.length > 2048) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, mac] = parts;
  if (!payload || !mac) return null;
  const expected = createHmac("sha256", sessionSecret()).update(`${domain}:${payload}`).digest("base64url");
  const gotBuf = Buffer.from(mac);
  const expBuf = Buffer.from(expected);
  if (gotBuf.length !== expBuf.length || !timingSafeEqual(gotBuf, expBuf)) return null;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

export function sealWorkspaceCookie(workspaceId: string): string {
  return seal("churro-ws-v1", { wsId: workspaceId });
}

export function sealActorCookie(actorId: string, workspaceId: string): string {
  return seal("churro-actor-v1", { actorId, wsId: workspaceId });
}

function parseCookieMap(header: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!header) return map;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) map.set(k, v);
  }
  return map;
}

export type ResolvedSession = {
  workspaceId: string;
  actor: Person;
  autonomy: AutonomyMode;
  isNewWorkspace: boolean;
  isNewActor: boolean;
  forged: boolean;
  forgedReason?: string;
};

/**
 * Resolves the visitor's workspace and acting person strictly from signed httpOnly cookies.
 * Never trusts body.actor, body.role, or custom headers.
 * If a cookie is present but fails HMAC verification (or belongs to a different workspace), marks `forged: true`.
 */
export function readSession(req: Pick<Request, "headers">): ResolvedSession {
  const cookies = parseCookieMap(req.headers.get("cookie"));
  const rawWs = cookies.get(WS_COOKIE);
  const rawActor = cookies.get(ACTOR_COOKIE);

  let workspaceId: string;
  let isNewWorkspace = false;
  let forged = false;
  let forgedReason: string | undefined;

  if (rawWs) {
    const opened = open("churro-ws-v1", rawWs) as { wsId?: unknown } | null;
    if (!opened || typeof opened.wsId !== "string" || !/^[a-zA-Z0-9_-]{8,80}$/.test(opened.wsId)) {
      workspaceId = `ws-${randomUUID()}`;
      isNewWorkspace = true;
      forged = true;
      forgedReason = "Workspace cookie signature is invalid.";
    } else {
      workspaceId = opened.wsId;
    }
  } else {
    workspaceId = `ws-${randomUUID()}`;
    isNewWorkspace = true;
  }

  let actor: Person = getPersonById(DEFAULT_ACTOR_ID) ?? PEOPLE_BY_ID.get(DEFAULT_ACTOR_ID)!;
  let isNewActor = false;

  if (rawActor) {
    const opened = open("churro-actor-v1", rawActor) as { actorId?: unknown; wsId?: unknown } | null;
    if (!opened || typeof opened.actorId !== "string" || typeof opened.wsId !== "string") {
      forged = true;
      forgedReason = forgedReason ?? "Actor cookie signature is invalid.";
    } else if (!isNewWorkspace && opened.wsId !== workspaceId) {
      forged = true;
      forgedReason = forgedReason ?? "Actor cookie does not match this workspace.";
    } else {
      const found = getPersonById(opened.actorId);
      if (!found) {
        forged = true;
        forgedReason = forgedReason ?? "Actor cookie references an unknown person.";
      } else {
        actor = found;
      }
    }
  } else {
    isNewActor = true;
  }

  const ws = ensureWorkspace(workspaceId);
  return {
    workspaceId,
    actor,
    autonomy: ws.autonomy,
    isNewWorkspace,
    isNewActor,
    forged,
    ...(forgedReason ? { forgedReason } : {}),
  };
}

export function sessionCookieHeader(name: string, value: string): string {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${60 * 60 * 24 * 7}${secure}`;
}

export function attachSessionCookies<T extends Response>(res: T, workspaceId: string, actorId: string): T {
  res.headers.append("set-cookie", sessionCookieHeader(WS_COOKIE, sealWorkspaceCookie(workspaceId)));
  res.headers.append("set-cookie", sessionCookieHeader(ACTOR_COOKIE, sealActorCookie(actorId, workspaceId)));
  return res;
}

export function logRefusal(
  session: ResolvedSession,
  threadId: string,
  summary: string,
  ruleId: string,
  proposalId?: string,
): AuditEntry {
  const at = new Date().toISOString();
  const entry: AuditEntry = {
    id: `R-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
    at,
    threadId,
    actor: session.actor.name,
    action: "invalid_blocked",
    summary,
    ruleId,
    ...(proposalId ? { proposalId } : {}),
  };
  return appendAudit(session.workspaceId, entry, { actorId: session.actor.id, actorRole: session.actor.role });
}

export function enforcePermission(
  session: ResolvedSession,
  action: Action,
  ctx: PermissionContext,
  auditMeta: { threadId: string; proposalId?: string; ruleId?: string },
): { ok: true } | { ok: false; decision: PermissionDecision; entry: AuditEntry; response: Response } {
  const settings = ctx.settings ?? getBrainState(session.workspaceId).settings;
  const decision = checkPermission(session.actor, action, { ...ctx, settings });
  if (decision.allowed) return { ok: true };
  const reason = decision.reason ?? "Action refused by role policy.";
  const entry = logRefusal(
    session,
    auditMeta.threadId,
    `Refused (${session.actor.role}): ${reason}`,
    auditMeta.ruleId ?? `RBAC-${action}`,
    auditMeta.proposalId,
  );
  const response = new Response(
    JSON.stringify({
      error: reason,
      code: decision.code,
      approver: decision.approver,
      entry,
    }),
    { status: 403, headers: { "content-type": "application/json", "cache-control": "no-store" } },
  );
  return { ok: false, decision, entry, response };
}

export function rejectForgedSession(session: ResolvedSession, threadId: string): Response {
  const reason = session.forgedReason ?? "Invalid or tampered session cookie.";
  const entry = logRefusal(session, threadId, `Blocked forged cookie: ${reason}`, "RBAC-COOKIE");
  return new Response(
    JSON.stringify({ error: "Session cookie invalid or tampered. Please refresh the demo switch.", code: "forged_cookie", entry }),
    { status: 403, headers: { "content-type": "application/json", "cache-control": "no-store" } },
  );
}
