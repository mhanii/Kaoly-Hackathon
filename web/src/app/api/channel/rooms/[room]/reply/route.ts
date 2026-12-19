import { z } from "zod";
import { cleanText, getRoom, isHost, markReplied, post } from "@/lib/channel/rooms";
import { verifyProposal } from "@/lib/sign";
import type { Proposal } from "@/lib/types";
import { fail, ok, readJson } from "../../../../_util";

type Ctx = { params: Promise<{ room: string }> };
const Body = z.object({ hostKey: z.string().max(100), proposal: z.record(z.string(), z.unknown()), actor: z.string().trim().min(1).max(80) }).strict();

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
  const proposal = p.data.proposal as unknown as Proposal;
  if (proposal.kind !== "customer_message" || !verifyProposal(proposal)) return fail("Proposition non signée ou invalide.", 403);
  const text = cleanText(proposal.message);
  if (!text) return fail("Message vide ou trop long (500 caractères au maximum).");
  if (!markReplied(r, proposal.id)) return ok({ duplicate: true });
  const res = post(r, "agent", text, proposal.id);
  return res.ok ? ok({ message: res.message }) : fail(res.error, res.status);
}
