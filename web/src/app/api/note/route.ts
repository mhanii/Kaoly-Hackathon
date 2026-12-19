import { currentBrain } from "@/lib/policy";
import { z } from "zod";
import { EngineError, readNote } from "@/lib/engine";
import { guard, fail, ok, readJson, zodMessage } from "../_util";

const MAX_AUDIO_B64 = Math.ceil((3 * 1024 * 1024 * 4) / 3); // 3 MB of audio
const Body = z.object({
  threadId: z.string().regex(/^PLAN-\d{4}-\d{4}$/),
  text: z.string().max(2000).optional(),
  audio: z.object({
    base64: z.string().min(4).max(MAX_AUDIO_B64).base64(),
    mime: z.string().regex(/^audio\/[a-z0-9.+-]+(;\s*codecs=[a-z0-9.,+-]+)?$/i),
  }).optional(),
}).strict();

const check = guard(30);
export async function POST(req: Request) {
  const error = check();
  if (error) return error;
  let raw: unknown;
  try { raw = await readJson(req, MAX_AUDIO_B64 + 4096); } catch (e) {
    return fail(e instanceof Error && e.message === "too_big" ? "Note trop longue (3 Mo d'audio ou 2000 caractères au maximum)." : "Requête illisible.", e instanceof Error && e.message === "too_big" ? 413 : 400);
  }
  const p = Body.safeParse(raw);
  if (!p.success) return fail(zodMessage(p.error));
  try {
    return ok(await readNote(p.data,currentBrain(req).settings));
  } catch (e) {
    if (e instanceof EngineError) return fail(e.message, e.status);
    return fail("La note n'a pas pu être lue. Réessayez.", 500);
  }
}
