import { createRoom } from "@/lib/channel/rooms";
import { fail, ok } from "../../_util";

// The case screen calls this once. The phone only gets `url`; `hostKey` stays on the big screen.
let until = 0, count = 0;
export async function POST(req: Request) {
  const now = Date.now();
  if (now >= until) { until = now + 60_000; count = 0; }
  if (++count > 30) return fail("Trop de requêtes. Réessayez dans une minute.", 429);
  const r = createRoom();
  if (!r) return fail("Trop de conversations ouvertes.", 503);
  const origin = new URL(req.url).origin;
  const base = (process.env.PUBLIC_BASE_URL || req.headers.get("origin") || origin).replace(/\/$/, "");
  return ok({ room: r.room, hostKey: r.hostKey, expiresAt: r.expiresAt, url: `${base}/me/${r.room}` });
}
