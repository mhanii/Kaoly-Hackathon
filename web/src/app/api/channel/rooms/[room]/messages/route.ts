import { z } from "zod";
import { cleanText, getRoom, post, since } from "@/lib/channel/rooms";
import { fail, ok, readJson } from "../../../../_util";

type Ctx = { params: Promise<{ room: string }> };
const Body = z.object({ text: z.string().max(2000) }).strict();

/** Customer (phone) sends a message. Open to anyone who holds the room id. */
export async function POST(req: Request, { params }: Ctx) {
  const { room } = await params;
  const r = getRoom(room);
  if (!r) return fail("Cette conversation a expiré.", 404);
  let raw: unknown;
  try { raw = await readJson(req, 4096); } catch { return fail("Requête illisible."); }
  const p = Body.safeParse(raw);
  if (!p.success) return fail("Requête invalide.");
  const text = cleanText(p.data.text);
  if (!text) return fail("Message vide ou trop long (500 caractères au maximum).");
  const res = post(r, "customer", text);
  return res.ok ? ok({ message: res.message }) : fail(res.error, res.status);
}

/** Polling fallback and catch-up: GET ?after=<seq>. */
export async function GET(req: Request, { params }: Ctx) {
  const { room } = await params;
  const r = getRoom(room);
  if (!r) return fail("Cette conversation a expiré.", 404);
  const after = Math.max(0, Number(new URL(req.url).searchParams.get("after") ?? 0) || 0);
  return ok({ messages: since(r, after), last: r.seq, expiresAt: r.expiresAt });
}
