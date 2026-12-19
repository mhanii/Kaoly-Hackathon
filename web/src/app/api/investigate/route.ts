import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { z } from "zod";
import { sealPolicy, openPolicy } from "@/lib/sign";
import { stageReplies } from "@/lib/reply-document";
import { coverageChoice, questionId, reviewHistory } from "@/lib/lead-review";
import {
  CASE_BY_ID,
  CASE_IDS,
  DATA,
  EMAIL_BY_ID,
  INVOICE_BY_ID,
  PLAN_BY_ID,
} from "@/lib/agent/data";
import { buildTemplateValues } from "@/lib/agent/gate";
import { currentInvestigateMode, runInvestigation } from "@/lib/agent/investigate";
import { getRunRecord, listRunRecords, runWithWorkspaceMemory } from "@/lib/agent/memory";
import { acquireInvestigationSlot } from "@/lib/agent/quota";
import { resolveCaseEntry } from "@/lib/agent/tools";
import { roleToTitle } from "@/lib/access/policy";
import {
  attachSessionCookies,
  enforcePermission,
  readSession,
  rejectForgedSession,
} from "@/lib/access/server";
import { appendAudit, getBrainState } from "@/lib/db/index";
import { getJob } from "@/lib/engine";
import { mask, newRun, VARIABLES } from "@/lib/privacy";
import type { InvestigateStepEvent } from "@/lib/types";
import { fail, guard, ok, readJson, zodMessage } from "../_util";

const BodySchema = z
  .object({
    caseId: z.string().trim().min(1).max(64),
    lang: z.enum(["en", "fr"]).optional(),
    role: z.enum(["investigator", "reminder", "renewal"]).optional(),
    // Accepted for backwards compatibility; effective tool list always derives from the signed session actor's title.
    title: z
      .enum(["technician", "dispatcher", "accountant", "director"])
      .optional(),
    message: z.string().max(2000).optional(),
    emailOverride: z
      .object({
        subject: z.string().max(300).optional(),
        body: z.string().max(3000).optional(),
      })
      .strict()
      .optional(),
    humanAnswer: z
      .object({
        questionId: z.string().trim().min(1).max(120),
        answer: z.string().trim().min(1).max(300),
        who: z.string().trim().max(80).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const check = guard(40);

export function GET(req: Request) {
  const err = check();
  if (err) return err;
  const session = readSession(req);
  const url = new URL(req.url);
  if (url.searchParams.has("directory")) {
    return attachSessionCookies(
      ok({ ...currentInvestigateMode(), cases: DATA.cases }),
      session.workspaceId,
      session.actor.id,
    );
  }
  const runId = url.searchParams.get("runId")?.trim();
  if (runId) {
    const rec = getRunRecord(runId);
    if (!rec) {
      return attachSessionCookies(fail("Record not found.", 404), session.workspaceId, session.actor.id);
    }
    return attachSessionCookies(ok({ run: rec }), session.workspaceId, session.actor.id);
  }
  const caseId = url.searchParams.get("caseId")?.trim();
  if (caseId) {
    const summary = CASE_BY_ID.get(caseId);
    const email = EMAIL_BY_ID.get(caseId);
    const plan = PLAN_BY_ID.get(caseId);
    const entry = resolveCaseEntry(caseId);
    const invoice = entry.invoiceId
      ? INVOICE_BY_ID.get(entry.invoiceId)
      : INVOICE_BY_ID.get(caseId);
    if (!summary && !email && !plan && !invoice) {
      return attachSessionCookies(fail("Unknown case.", 404), session.workspaceId, session.actor.id);
    }
    const previewRun = newRun();
    const rawPreview =
      [email?.subject, email?.body, plan?.notes_dispatch]
        .filter(Boolean)
        .join("\n") ||
      summary?.title ||
      caseId;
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
    return fail("Unreadable request.");
  }
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) return fail(zodMessage(parsed.error));

  const cid = parsed.data.caseId;
  const isFreeText = cid === "FREE-TEXT" || cid.startsWith("PHONE-");
  if (!isFreeText && !CASE_IDS.has(cid)) {
    return fail("This case is not part of the audit.", 404);
  }

  const settings = getBrainState(session.workspaceId).settings;
  const summary = CASE_BY_ID.get(cid);
  if (summary) {
    const assignedTechId = getJob(cid)?.technician.id;
    if (session.actor.role === "technician" && !assignedTechId) {
      const isInvoiceCase = summary.category === "contested_invoice" || /^M\d|^LY-F|^FA/.test(cid);
      enforcePermission(
        session,
        isInvoiceCase ? "billing_correct" : "visit_decide",
        { branch: summary.agency, settings },
        { threadId: cid, ruleId: isInvoiceCase ? "RBAC-INVOICES" : "RBAC-OWN-JOB" },
      );
      return attachSessionCookies(
        fail(isInvoiceCase ? "Your role cannot see invoices." : "Technicians can only view their own assigned jobs.", 403),
        session.workspaceId,
        session.actor.id,
      );
    }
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

  if (process.env.FAKE_MODEL === "1") {
    return fail("The simulator is reserved for tests.", 503);
  }

  const product = new URL(req.url).searchParams.has("product");
  const human = parsed.data.humanAnswer;
  const jar = await cookies();
  const prior = openPolicy(jar.get("churro-coverage")?.value ?? "") as {
    coverage?: number;
  } | null;
  let choice = prior?.coverage ?? -1;
  let setCoverageCookie = false;
  if (
    product &&
    human?.questionId === questionId &&
    currentInvestigateMode().mode === "checklist"
  ) {
    choice = coverageChoice(human.answer);
    if (choice < 0 || !questionId.startsWith(cid + ":")) {
      return fail("Unrecognized answer.", 422);
    }
    delete parsed.data.humanAnswer;
    setCoverageCookie = true;
  }

  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "local";
  const slot = acquireInvestigationSlot(ip);
  if (!slot.ok) return fail(slot.error, slot.status);

  const effectiveTitle = roleToTitle(session.actor.role);
  const effectiveReq = {
    ...parsed.data,
    lang: "en" as const,
    title: effectiveTitle,
    ...(parsed.data.humanAnswer
      ? { humanAnswer: { ...parsed.data.humanAnswer, who: session.actor.name } }
      : {}),
  };

  const encoder = new TextEncoder();
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (cancelled) return;
        const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(encoder.encode(frame));
      };
      try {
        const inputs: { seen: string; masked: number }[] = [];
        const steps: InvestigateStepEvent[] = [];
        const result = await runWithWorkspaceMemory(
          { workspaceId: session.workspaceId, actor: session.actor },
          () =>
            runInvestigation(
              effectiveReq,
              {
                onStart: (ev) => send("start", ev),
                onStep: (ev) => {
                  steps.push(ev);
                  send("step", ev);
                },
                onMasked: (ev) => inputs.push(ev),
                onVerdict: (ev) => send("verdict", ev),
                onDraft: (ev) => {
                  if (!product) send("draft", ev);
                },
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
            summary: `${result.modeLabel} [${effectiveTitle}]: ${result.headline} (${result.stepsCount} steps, ${result.proposals.length} draft(s)).`,
            ruleId: "INVESTIGATE",
            ...(result.model ? { model: result.model } : {}),
          },
          {
            actorId: result.mode === "ai" ? "AG-CHURRO" : session.actor.id,
            actorRole: result.mode === "ai" ? "agent" : session.actor.role,
          },
        );
        if (product) {
          const reviewed = reviewHistory(result, steps, "en", choice);
          send("result", { ...stageReplies(reviewed), inputs });
        } else {
          send("result", result);
        }
      } catch (e) {
        const msg =
          e instanceof Error && e.message.includes("privacy")
            ? e.message
            : "The investigation was interrupted. Please try again.";
        send("error", { error: msg });
      } finally {
        slot.release();
        if (!cancelled) controller.close();
      }
    },
    cancel() {
      cancelled = true;
    },
  });

  const headers = new Headers({
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-store, no-transform",
    "x-accel-buffering": "no",
  });
  if (setCoverageCookie) {
    headers.append(
      "set-cookie",
      `churro-coverage=${encodeURIComponent(sealPolicy({ coverage: choice }))}; Path=/; HttpOnly; SameSite=Lax`,
    );
  }
  return attachSessionCookies(
    new Response(stream, { status: 200, headers }),
    session.workspaceId,
    session.actor.id,
  );
}
