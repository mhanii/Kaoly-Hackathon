import { z } from "zod";
import { randomUUID } from "node:crypto";
import { CASE_BY_ID, CASE_IDS, DATA } from "@/lib/agent/data";
import { currentInvestigateMode, runInvestigation } from "@/lib/agent/investigate";
import { runWithWorkspaceMemory } from "@/lib/agent/memory";
import { getJob } from "@/lib/engine";
import {
  attachSessionCookies,
  enforcePermission,
  readSession,
  rejectForgedSession,
} from "@/lib/access/server";
import { appendAudit, getBrainState } from "@/lib/db/index";
import { fail, guard, ok, readJson, zodMessage } from "../_util";

const BodySchema = z.object({
  caseId: z.string().trim().min(1).max(64),
  lang: z.enum(["en", "fr"]).optional(),
  humanAnswer: z.object({
    questionId: z.string().trim().min(1).max(120),
    answer: z.string().trim().min(1).max(300),
  }).strict().optional(),
}).strict();

const check = guard(40);

export function GET(req: Request) {
  const err = check();
  if (err) return err;
  const session = readSession(req);
  const res = ok({
    ...currentInvestigateMode(),
    meta: DATA.meta,
    cases: DATA.cases,
  });
  return attachSessionCookies(res, session.workspaceId, session.actor.id);
}

export async function POST(req: Request) {
  const err = check();
  if (err) return err;
  const session = readSession(req);
  if (session.forged) return rejectForgedSession(session, "investigate");

  let raw: unknown;
  try {
    raw = await readJson(req, 8192);
  } catch {
    return fail("Requête illisible.");
  }
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) return fail(zodMessage(parsed.error));
  const summary = CASE_BY_ID.get(parsed.data.caseId);
  if (!summary || !CASE_IDS.has(parsed.data.caseId)) {
    return fail("Ce dossier ne fait pas partie de l'audit.", 404);
  }

  const settings = getBrainState(session.workspaceId).settings;
  const assignedTechId = getJob(parsed.data.caseId)?.technician.id;
  const viewGate = enforcePermission(
    session,
    "view_job",
    { branch: summary.agency, assignedTechId, settings },
    { threadId: parsed.data.caseId, ruleId: "RBAC-VIEW" },
  );
  if (!viewGate.ok) return viewGate.response;

  if (parsed.data.humanAnswer) {
    const ansGate = enforcePermission(
      session,
      "answer_question",
      { branch: summary.agency, settings },
      { threadId: parsed.data.caseId, ruleId: "RBAC-ANSWER" },
    );
    if (!ansGate.ok) return ansGate.response;
  }

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(encoder.encode(frame));
      };
      try {
        const result = await runWithWorkspaceMemory(
          { workspaceId: session.workspaceId, actor: session.actor },
          () =>
            runInvestigation(
              parsed.data,
              {
                onStart: (ev) => send("start", ev),
                onStep: (ev) => send("step", ev),
              },
              settings,
            ),
        );
        appendAudit(
          session.workspaceId,
          {
            id: `I-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
            at: new Date().toISOString(),
            threadId: parsed.data.caseId,
            actor: result.mode === "ai" ? "Churro" : session.actor.name,
            action: "read",
            summary: `${result.modeLabel}: ${result.headline} (${result.stepsCount} steps, ${result.proposals.length} draft(s)).`,
            ruleId: "INVESTIGATE",
            ...(result.model ? { model: result.model } : {}),
          },
          { actorId: result.mode === "ai" ? "AG-CHURRO" : session.actor.id, actorRole: result.mode === "ai" ? "agent" : session.actor.role },
        );
        send("result", result);
      } catch {
        send("error", { error: "L'enquête a été interrompue. Réessayez." });
      } finally {
        controller.close();
      }
    },
  });

  const headers = new Headers({
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store, no-transform",
    "x-accel-buffering": "no",
  });
  return attachSessionCookies(new Response(stream, { status: 200, headers }), session.workspaceId, session.actor.id);
}
