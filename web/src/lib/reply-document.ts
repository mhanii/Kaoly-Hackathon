import { CASE_BY_ID, DATA } from "./agent/data";
import { fill, type FillSegment } from "./privacy/fill";
import { replyTemplate } from "@/components/product/template";
import { signProposal } from "./sign";
import type { Proposal } from "./types";

export type ApprovedDocument = { segments: FillSegment[]; release: Proposal; delivery?: string };

/** The privacy library escapes HTML. React and room messages use text nodes,
 * so restore exactly one escape layer, without interpreting HTML. */
function plainText(text: string) {
  const entities: Record<string, string> = {
    "&lt;": "<",
    "&gt;": ">",
    "&amp;": "&",
    "&quot;": '"',
    "&#39;": "'",
    "&#123;": "{",
    "&#125;": "}",
  };
  return text.replace(
    /&(?:lt|gt|amp|quot|#39|#123|#125);/g,
    (m) => entities[m],
  );
}

export function resolveReply(p: Proposal) {
  const source = CASE_BY_ID.get(p.threadId);
  const ids = new Set([p.threadId, ...p.evidence.map((e) => e.rowId)]);
  const bill =
    DATA.invoices.find((i) => i.id === p.threadId) ??
    DATA.invoices.find(
      (i) => ids.has(i.id) && i.clientRef === source?.clientRef,
    );
  const contract = DATA.contracts.find(
    (c) => ids.has(c.contrat_id) && c.client_ref === source?.clientRef,
  );
  return fill(replyTemplate(p), {
    "customer.name": source?.clientName,
    "invoice.number": bill?.id,
    "invoice.amount":
      bill?.totalTtc == null
        ? undefined
        : new Intl.NumberFormat("fr-FR", {
            style: "currency",
            currency: "EUR",
          }).format(bill.totalTtc),
    "invoice.date": bill?.date,
    "invoice.due_date": bill?.dueDate,
    "contract.id": contract?.contrat_id,
    "contract.plan": contract?.formule,
    "company.name": "Brévane",
    "sender.name": p.owner.name,
  });
}

/** Called only after `decide` approved the original signed draft. Do not
 * mutate it, and do not serialize the delivery signature in the audit log. */
export function releaseReply(
  p: Proposal,
  filled: Extract<ReturnType<typeof fill>, { ok: true }>,
): ApprovedDocument {
  const segments = filled.segments.map((s) =>
    s.variable ? { ...s, text: plainText(s.text) } : s,
  );
  const { signature, ...draft } = p;
  if (!signature) throw Error("Missing signature");
  return {
    segments,
    release: signProposal({
      ...draft,
      message: segments.map((s) => s.text).join(""),
    }),
  };
}
