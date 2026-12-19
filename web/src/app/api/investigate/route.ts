import { z } from "zod";
import { CASE_IDS, DATA } from "@/lib/agent/data";
import { currentInvestigateMode, runInvestigation } from "@/lib/agent/investigate";
import { currentBrain } from "@/lib/policy";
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

export function GET() {
  const err = check();
  if (err) return err;
  return ok({
    ...currentInvestigateMode(),
    meta: DATA.meta,
    cases: DATA.cases,
  });
}

export async function POST(req: Request) {
  const err = check();
  if (err) return err;
  let raw: unknown;
  try {
    raw = await readJson(req, 8192);
  } catch {
    return fail("Requête illisible.");
  }
  const parsed = BodySchema.safeParse(raw);
  if (!parsed.success) return fail(zodMessage(parsed.error));
  if (!CASE_IDS.has(parsed.data.caseId)) {
    return fail("Ce dossier ne fait pas partie de l'audit.", 404);
  }

  const settings = currentBrain(req).settings;
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        controller.enqueue(encoder.encode(frame));
      };
      try {
        const inputs: {seen: string; masked: number}[] = [];
        const result = await runInvestigation(
          parsed.data,
          {
            onStart: (ev) => send("start", ev),
            onStep: (ev) => send("step", ev),
            onMasked: (ev) => inputs.push(ev),
          },
          settings,
        );
        send("result", inputs.length ? { ...result, inputs } : result);
      } catch {
        send("error", { error: "L'enquête a été interrompue. Réessayez." });
      } finally {
        controller.close();
      }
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
