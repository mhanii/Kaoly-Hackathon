import { isBlockedHash } from "@/lib/privacy";
import { fail, ok, readJson } from "../../_util";

// Receives only a SHA-256 hash. Never the address or number. Answers whether it belongs to a Brévane contact.
export async function POST(req: Request) {
  let b: unknown;
  try { b = await readJson(req, 512); } catch { return fail("Cannot read this request."); }
  const h = (b as { hash?: unknown })?.hash;
  if (typeof h !== "string" || !/^[a-f0-9]{64}$/i.test(h)) return fail("Invalid request.");
  const blocked = isBlockedHash(h);
  return ok({ blocked, reason: blocked ? "This contact is in the Brévane dataset and cannot be contacted from this tool." : null });
}
