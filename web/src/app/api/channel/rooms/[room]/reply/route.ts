import { z } from "zod";
import { cleanText, getRoom, isHost, markReplied, post } from "@/lib/channel/rooms";
import { verifyProposal } from "@/lib/sign";
import { getDelivery } from "@/lib/approved-files";
import { fail, ok, readJson } from "../../../../_util";

type Ctx = { params: Promise<{ room: string }> };
const Body = z.object({ hostKey: z.string().max(100), delivery: z.string().regex(/^[a-f0-9]{48}$/) }).strict();

/** Big screen only (hostKey). Sends ONLY the signed `customer_message` proposal a human approved. One message per approval. */
export async function POST(req: Request, { params }: Ctx) {
  const { room } = await params;
  const r = getRoom(room);
  if (!r) return fail("Cette conversation a expiré.", 404);
  let raw: unknown;
  try { raw = await readJson(req, 60_000); } catch { return fail("Requête illisible."); }
  const p = Body.safeParse(raw);
  if (!p.success) return fail("Requête invalide.");
  if (!isHost(r, p.data.hostKey)) return fail("Non autorisé.", 403);
  const receipt = getDelivery(p.data.delivery, room);
  if (!receipt || !r.messages.some(m => m.from === "customer")) return fail("Réponse non autorisée.", 403);
  const { proposal, invoice } = receipt;
  if (proposal.kind !== "customer_message" || !verifyProposal(proposal)) return fail("Proposition non signée ou invalide.", 403);
  const text = cleanText(proposal.message);
  if (!text) return fail("Message vide ou trop long (500 caractères au maximum).");
  if (r.replied.has(proposal.id)) return ok({ duplicate: true });
  const res = post(r, "agent", text, proposal.id, invoice);
  if (res.ok) markReplied(r, proposal.id);
  return res.ok ? ok({ message: res.message }) : fail(res.error, res.status);
}
