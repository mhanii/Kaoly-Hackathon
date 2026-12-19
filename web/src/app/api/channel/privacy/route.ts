import { exchanges, view } from "@/lib/privacy";
import { fail, ok } from "../../_util";

/** GET /api/channel/privacy?run=<id>            -> what the AI saw vs what you see, per exchange, with counts
 *  GET /api/channel/privacy?run=<id>&text=...   -> mask one text now (for the screen) */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const id = u.searchParams.get("run") ?? "";
  if (!/^[0-9a-f-]{36}$/.test(id)) return fail("Identifiant de passage invalide.");
  const run = { id };
  const text = u.searchParams.get("text");
  if (text !== null) return ok(view(text.slice(0, 4000), run));
  return ok(exchanges(run));
}
