import { isBlockedHash } from "@/lib/privacy";
import { fail, ok, readJson } from "../../_util";

// Receives only a SHA-256 hash. Never the address or number. Answers whether it belongs to a Brévane contact.
export async function POST(req: Request) {
  let b: unknown;
  try { b = await readJson(req, 512); } catch { return fail("Requête illisible."); }
  const h = (b as { hash?: unknown })?.hash;
  if (typeof h !== "string" || !/^[a-f0-9]{64}$/i.test(h)) return fail("Requête invalide.");
  const blocked = isBlockedHash(h);
  return ok({ blocked, reason: blocked ? "Ce contact figure dans les données Brévane : il ne peut pas être contacté depuis cet outil." : null });
}
