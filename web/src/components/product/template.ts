import type { Proposal } from "@/lib/types";

/** Legacy deterministic drafts already contain the invoice number. Show
 * the same variable form used by the reviewed template and the host room. */
export function replyTemplate(p: Proposal) {
  const message = p.message ?? "";
  if (message.includes("{{") || p.kind !== "customer_message") return message;
  const invoice = p.evidence.find((e) => e.file.startsWith("factures"))?.rowId;
  const greeting = message.replace(/^Bonjour,/, "Bonjour {{customer.name}},");
  return invoice
    ? greeting.replaceAll(invoice, "{{invoice.number}}")
    : greeting;
}
