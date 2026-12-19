import { z } from "zod";
import { CASE_BY_ID, CASE_IDS, DATA, EMAIL_BY_ID, INVOICE_BY_ID, PLAN_BY_ID } from "@/lib/agent/data";
import { buildTemplateValues } from "@/lib/agent/gate";
import { currentInvestigateMode, runInvestigation } from "@/lib/agent/investigate";
import { getRunRecord, listRunRecords } from "@/lib/agent/memory";
import { acquireInvestigationSlot } from "@/lib/agent/quota";
import { resolveCaseEntry } from "@/lib/agent/tools";
import { currentBrain } from "@/lib/policy";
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

export function GET(req: Request) {
  const err = check();
  if (err) return err;
  const url = new URL(req.url);
  const runId = url.searchParams.get("runId")?.trim();
  if (runId) {
    const rec = getRunRecord(runId);
    if (!rec) return fail("Enregistrement introuvable.", 404);
    return ok({ run: rec });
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
    return ok({
      ...currentInvestigateMode(),
      case: summary ?? null,
      email: email ?? null,
      plan: plan ?? null,
      invoice: invoice ?? null,
      maskResult: mask(rawPreview, previewRun),
      variables: VARIABLES,
      templateValues: buildTemplateValues(caseId),
      runs: listRunRecords(caseId),
    });
  }
  return ok({
    ...currentInvestigateMode(),
    meta: DATA.meta,
    cases: DATA.cases,
    recentRuns: listRunRecords().slice(0, 20),
  });
}

export async function POST(req: Request) {
  const err = check();
  if (err) return err;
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
  if (!isFreeText && !CASE_IDS.has(cid)) {
    return fail("Ce dossier ne fait pas partie de l'audit.", 404);
  }

  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
  const slot = acquireInvestigationSlot(ip);
  if (!slot.ok) return fail(slot.error, slot.status);

  const settings = currentBrain(req).settings;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(encoder.encode(frame));
      };
      try {
        const result = await runInvestigation(
          parsed.data,
          {
            onStart: (ev) => send("start", ev),
            onStep: (ev) => send("step", ev),
            onVerdict: (ev) => send("verdict", ev),
            onDraft: (ev) => send("draft", ev),
            onRefused: (ev) => send("refused", ev),
          },
          settings,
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

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}
