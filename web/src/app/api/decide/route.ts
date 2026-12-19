import { currentBrain } from "@/lib/policy";
import { z } from "zod";
import { decide } from "@/lib/engine";
import { CASE_IDS } from "@/lib/agent/data";
import { getInvoice, issueInvoice, issueDelivery } from "@/lib/approved-files";
import { verifyProposal } from "@/lib/sign";
import { releaseReply, resolveReply } from "@/lib/reply-document";
import { guard, fail, ok, readJson, zodMessage } from "../_util";

const Evidence = z.object({ file: z.string().max(200), rowId: z.string().max(200), date: z.string().max(40).optional(), quote: z.string().max(2000) });
const Line = z.object({ label: z.string().max(300), qty: z.number(), unitHt: z.number(), totalHt: z.number(), coveredBy: z.string().max(300).optional() });
const Proposal = z.object({
  id: z.string().max(100), threadId: z.string().max(40),
  kind: z.enum(["cancel_visit", "close_job", "draft_invoice", "block_invoice", "draft_quote", "warranty_claim", "customer_message", "order_part"]),
  title: z.string().max(500), why: z.string().max(2000),
  rule: z.object({ id: z.string().max(100), text: z.string().max(2000) }),
  evidence: z.array(Evidence).max(20), needsApproval: z.boolean(),
  owner: z.object({ role: z.string().max(200), name: z.string().max(200) }),
  lines: z.array(Line).max(30).optional(), amountHt: z.number().optional(), message: z.string().max(2000).optional(),
  signature: z.string().max(128),
}).strict();
const Body = z.object({
  proposal: Proposal,
  decision: z.enum(["approve", "reject"]),
  actor: z.string().trim().min(1).max(80),
  room: z.string().regex(/^[0-9a-f]{32}$/).optional(),
  invoice: z.string().regex(/^[0-9a-f]{48}$/).optional(),
  seen: z.array(z.string().max(100)).max(2500),
}).strict();

const check = guard(90);
export async function POST(req: Request) {
  const error = check();
  if (error) return error;
  let raw: unknown;
  try { raw = await readJson(req, 100_000); } catch { return fail("Cannot read this request."); }
  const p = Body.safeParse(raw);
  if (!p.success) return fail(zodMessage(p.error));
  const draft = p.data.proposal;
  const document = p.data.decision === "approve" && draft.kind === "customer_message"
    && draft.message && CASE_IDS.has(draft.threadId) && verifyProposal(draft)
    ? resolveReply(draft) : null;
  if (document && !document.ok) return fail(document.message,422);
  const { room, invoice } = p.data;
  if (invoice && (!document || getInvoice(invoice)?.proposal.threadId !== draft.threadId)) {
    return fail("Invoice expired or unrelated to this case.", 422);
  }
  const entry = decide(p.data,currentBrain(req).settings);
  if (entry.action !== "approved") return ok(entry);
  if (document?.ok) {
    const approved = releaseReply(draft,document);
    if (room) approved.delivery = issueDelivery(approved.release, entry.at, room, invoice);
    return ok({ ...entry, document: approved });
  }
  return ok({ ...entry, invoice: issueInvoice(draft, entry.at) });
}
