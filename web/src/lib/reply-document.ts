import { CASE_BY_ID, DATA } from "./agent/data";
import { fill, type FillSegment } from "./privacy/fill";
import { replyTemplate } from "@/components/product/template";
import { signProposal, verifyProposal } from "./sign";
import type {
  DraftTemplateBundle,
  InvestigateResultEvent,
  Proposal,
} from "./types";

export type ApprovedDocument = {
  segments: FillSegment[];
  release: Proposal;
  delivery?: string;
};

// Gate verifies a fully resolved draft, but the review UI gets only the
// template. Keep the verified values on the server until a human approves it.
const shared = globalThis as typeof globalThis & {
  __replyValues?: Map<
    string,
    { until: number; values: DraftTemplateBundle["values"] }
  >;
};
const values = (shared.__replyValues ??= new Map());
export function stageReplies(result: InvestigateResultEvent) {
  const now = Date.now();
  for (const [key, item] of values) if (item.until <= now) values.delete(key);
  const proposals = result.proposals.map((p) => {
    const draft = result.draftTemplates.find((d) => d.proposalId === p.id);
    if (!draft || p.kind !== "customer_message" || !verifyProposal(p)) return p;
    const checked = fill(draft.template, draft.values);
    if (!checked.ok || checked.text !== p.message)
      throw Error("Unverified template");
    const copy = { ...draft.values };
    if (copy["contact.name"] === "Direction") delete copy["contact.name"];
    // No named recipient in this export. For a rule-written greeting, omit
    // the salutation variable. Never silently change a model-written draft.
    const template =
      result.mode === "checklist" && !copy["contact.name"]
        ? draft.template.replace(/^Bonjour \{\{contact.name\}\},/, "Bonjour,")
        : draft.template;
    const { signature, ...original } = p;
    if (!signature) throw Error("Missing signature");
    const staged = signProposal({ ...original, message: template });
    if (values.size >= 500) values.delete(values.keys().next().value!);
    values.set(staged.signature, { until: now + 7200000, values: copy });
    return staged;
  });
  return { ...result, proposals, draftTemplates: [] };
}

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
  const staged = values.get(p.signature);
  if (staged)
    return fill(
      p.message ?? "",
      staged.until > Date.now() ? staged.values : {},
    );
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
