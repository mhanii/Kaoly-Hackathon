import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Role } from "@/lib/access/policy";
import {
  attachSessionCookies,
  enforcePermission,
  readSession,
  rejectForgedSession,
} from "@/lib/access/server";
import { CASE_BY_ID, CASE_IDS, DATA, EMAIL_BY_ID, INVOICE_BY_ID, PLAN_BY_ID } from "@/lib/agent/data";
import { buildTemplateValues } from "@/lib/agent/gate";
import { currentInvestigateMode, runInvestigation } from "@/lib/agent/investigate";
import { getRunRecord, listRunRecords, runWithWorkspaceMemory } from "@/lib/agent/memory";
import { acquireInvestigationSlot } from "@/lib/agent/quota";
import { resolveCaseEntry } from "@/lib/agent/tools";
import type { Title } from "@/lib/agent/types";
import { appendAudit, getBrainState } from "@/lib/db/index";
import { getJob } from "@/lib/engine";
import { mask, newRun, VARIABLES } from "@/lib/privacy";
import { fail, guard, ok, readJson, zodMessage } from "../_util";

const BodySchema = z.object({
  caseId: z.string().trim().min(1).max(64),
  lang: z.enum(["en", "fr"]).optional(),
  role: z.enum(["investigator", "reminder", "renewal"]).optional(),
  title: z.enum(["technician", "dispatcher", "accountant", "director"]).optional(),
  message: z.string().max(2000).optional(),
  emailOverride: z.object({
    subject: z.string().max(300).optional(),
    body: z.string().max(3000).optional(),
  }).strict().optional(),
  humanAnswer: z.object({
    questionId: z.string().trim().min(1).max(120),
    answer: z.string().trim().min(1).max(300),
    who: z.string().trim().max(80).optional(),
  }).strict().optional(),
}).strict();

const check = guard(40);

function titleFromActorRole(role: Role): Title {
  if (role === "technician") return "technician";
  if (role === "dispatcher") return "dispatcher";
  if (role === "accounting") return "accountant";
  return "director";
}

export function GET(req: Request) {
  const err = check();
  if (err) return err;
  const session = readSession(req);
  const url = new URL(req.url);
  const runId = url.searchParams.get("runId")?.trim();
  if (runId) {
    const rec = getRunRecord(runId);
    if (!rec) return fail("Enregistrement introuvable.", 404);
    return attachSessionCookies(ok({ run: rec }), session.workspaceId, session.actor.id);
  }
  const caseId = url.searchParams.get("caseId")?.trim();
  if (caseId) {
    const summary = CASE_BY_ID.get(caseId);
    const email = EMAIL_BY_ID.get(caseId);
    const plan = PLAN_BY_ID.get(caseId);
    const entry = resolveCaseEntry(caseId);
    const invoice = entry.invoiceId ? INVOICE_BY_ID.get(entry.invoiceId) : INVOICE_BY_ID.get(caseId);
    if (!summary && !email && !plan && !invoice) return fail("Dossier inconnu.", 404);
    const previewRun = newRun();
    const rawPreview = [email?.subject, email?.body, plan?.notes_dispatch].filter(Boolean).join("\n") || summary?.title || caseId;
    return attachSessionCookies(
      ok({
        ...currentInvestigateMode(),
        case: summary ?? null,
        email: email ?? null,
        plan: plan ?? null,
        invoice: invoice ?? null,
        maskResult: mask(rawPreview, previewRun),
        variables: VARIABLES,
        templateValues: buildTemplateValues(caseId),
        runs: listRunRecords(caseId),
      }),
      session.workspaceId,
      session.actor.id,
    );
  }
  const res = ok({
    ...currentInvestigateMode(),
    meta: DATA.meta,
    cases: DATA.cases,
    recentRuns: listRunRecords().slice(0, 20),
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
    raw = await readJson(req, 16384);
  } catch {
    return fail("Requête illisible.");
  }
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) return fail(zodMessage(parsed.error));

  const cid = parsed.data.caseId;
  const isFreeText = cid === "FREE-TEXT" || cid.startsWith("PHONE-");
  const summary = CASE_BY_ID.get(cid);
  if (!isFreeText && (!summary || !CASE_IDS.has(cid))) {
    return fail("Ce dossier ne fait pas partie de l'audit.", 404);
  }

  const settings = getBrainState(session.workspaceId).settings;
  if (summary) {
    const assignedTechId = getJob(cid)?.technician.id;
    const viewGate = enforcePermission(
      session,
      "view_job",
      { branch: summary.agency, assignedTechId, settings },
      { threadId: cid, ruleId: "RBAC-VIEW" },
    );
    if (!viewGate.ok) return viewGate.response;
  }

  if (parsed.data.humanAnswer) {
    const ansGate = enforcePermission(
      session,
      "answer_question",
      { branch: summary?.agency ?? "all", settings },
      { threadId: cid, ruleId: "RBAC-ANSWER" },
    );
    if (!ansGate.ok) return ansGate.response;
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
  const slot = acquireInvestigationSlot(`${session.workspaceId}:${ip}`);
  if (!slot.ok) return fail(slot.error, slot.status);

  // Server enforces actor's title strictly from signed session cookie (never escalates via request body).
  const cookieTitle = titleFromActorRole(session.actor.role);
  const effectiveTitle: Title = cookieTitle === "director" && parsed.data.title ? parsed.data.title : cookieTitle;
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
              { ...parsed.data, title: effectiveTitle },
              {
                onStart: (ev) => send("start", ev),
                onStep: (ev) => send("step", ev),
                onVerdict: (ev) => send("verdict", ev),
                onDraft: (ev) => send("draft", ev),
                onRefused: (ev) => send("refused", ev),
              },
              settings,
            ),
        );
        appendAudit(
          session.workspaceId,
          {
            id: `I-${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`,
            at: new Date().toISOString(),
            threadId: cid,
            actor: result.mode === "ai" ? "Churro" : session.actor.name,
            action: "read",
            summary: `${result.modeLabel}: ${result.headline} (${result.stepsCount} steps, ${result.proposals.length} draft(s)).`,
            ruleId: "INVESTIGATE",
            ...(result.model ? { model: result.model } : {}),
          },
          { actorId: result.mode === "ai" ? "AG-CHURRO" : session.actor.id, actorRole: result.mode === "ai" ? "agent" : session.actor.role },
        );
        send("result", result);
      } catch (e) {
        const msg = e instanceof Error && e.message.includes("privacy") ? e.message : "L'enquête a été interrompue. Réessayez.";
        send("error", { error: msg });
      } finally {
        slot.release();
        controller.close();
      }
    },
    cancel() {
      slot.release();
    },
  });

  const headers = new Headers({
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store, no-transform",
    "x-accel-buffering": "no",
  });
  return attachSessionCookies(new Response(stream, { status: 200, headers }), session.workspaceId, session.actor.id);
}
