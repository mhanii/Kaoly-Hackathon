import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { guard, fail, ok, readJson } from "../_util";
import { currentBrain } from "@/lib/policy";
import { getQueue, decide } from "@/lib/engine";
import { sealPolicy, openPolicy, sha } from "@/lib/sign";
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
type Session = {
  version: number;
  grants: Grants;
  approved: Set<string>;
  day: string;
  used: number;
  until: number;
  hold?: { ids: string[]; at: number; brain: number };
};
const root = globalThis as typeof globalThis & {
  __autonomy?: Map<string, Session>;
};
const sessions = (root.__autonomy ??= new Map());
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Paris" }).format(
    new Date(),
  );
async function session() {
  const jar = await cookies();
  const cookie = openPolicy(jar.get("churro-autonomy")?.value ?? "") as {
    scope?: string;
  } | null;
  const now = Date.now();
  for (const [id, s] of sessions) if (s.until <= now) sessions.delete(id);
  let scope = cookie?.scope;
  if (!scope || !sessions.has(scope)) {
    scope = randomUUID();
    if (sessions.size >= 500) sessions.delete(sessions.keys().next().value!);
    sessions.set(scope, {
      version: 1,
      grants: {},
      approved: new Set(),
      day: today(),
      used: 0,
      until: now + 7200000,
    });
    jar.set("churro-autonomy", sealPolicy({ scope }), {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
    });
  }
  const s = sessions.get(scope)!;
  if (s.day !== today()) {
    s.day = today();
    s.used = 0;
  }
  return { s, scope };
}
function state(s: Session): Control {
  return {
    version: s.version,
    grants: s.grants,
    held: s.hold?.ids ?? [],
    remainingMs: Math.max(0, (s.hold?.at ?? 0) - Date.now()),
    used: s.used,
  };
}
function log(summary: string): AuditEntry {
  return {
    id: "B-" + randomUUID(),
    threadId: "brain",
    actor: "Management",
    at: new Date().toISOString(),
    ruleId: "B-autonomy",
    summary,
    action: "approved",
  };
}
export async function GET() {
  const error = check();
  if (error) return error;
  return ok({ state: state((await session()).s) });
}
export async function POST(req: Request) {
  const error = check();
  if (error) return error;
  if (
    req.headers.get("sec-fetch-site") === "cross-site" ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return fail("Origine ou format invalide.", 403);
  const input = request.safeParse(
    await readJson(req, 100000).catch(() => null),
  );
  if (!input.success) return fail("Demande invalide.");
  const body = input.data;
  const { s, scope } = await session();
  if (body.action === "stop") {
    s.hold = undefined;
    for (const agent of agents)
      if (s.grants[agent]?.mode === "auto")
        s.grants[agent] = { ...s.grants[agent]!, mode: "ask" };
    s.version++;
    return ok({
      state: state(s),
      entries: [log("Automatic drafts stopped · manual review restored")],
    });
  }
  const brain = currentBrain(req);
  const queue = (id: QueueId) =>
    getQueue(brain.settings).find((g) => g.id === id)!.cases;
  const skipped = new Set([...body.seen, ...s.approved]);
  const conflict = () => fail("Aperçu expiré. Vérifiez les règles.", 409);
  if (body.action === "release") {
    if (!s.hold || s.version !== body.version || Date.now() < s.hold.at)
      return conflict();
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
        const entry = decide(
          {
            proposal,
            actor: "Reminder agent",
            seen: [...skipped],
            decision: "approve",
          },
          brain.settings,
        );
        if (entry.action === "approved") {
          s.used++;
          s.approved.add(proposal.id);
          skipped.add(proposal.id);
        }
        entries.push(entry);
      }
    }
    if (!entries.length)
      entries.push(log("Hold cancelled · no eligible draft"));
    return ok({ state: state(s), entries });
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
    return ok({ state: state(s), preview: { ...list, token } });
  }
  const verified = parsed?.data;
  if (
    !verified ||
    verified.scope !== scope ||
    verified.version !== s.version ||
    verified.expires < Date.now() ||
    verified.digest !== digest
  )
    return conflict();
  s.grants[agent] = grant;
  s.version++;
  if (list.automatic.length)
    s.hold = {
      ids: list.automatic,
      at: Date.now() + holdMs,
      brain: brain.version,
    };
  return ok({
    state: state(s),
    entries: [
      log(
        `${agent} · ${grant.mode}${grant.mode === "auto" ? ` < €${grant.limit} · ${list.automatic.length} held` : ""}`,
      ),
    ],
  });
}
