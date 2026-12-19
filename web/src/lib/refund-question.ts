import mail from "../brevane/dispute.json" with { type: "json" };
import type { AgentQuestion, InvestigateStepEvent } from "./agent/types.ts";

const paid = mail.invoices.filter((invoice) => invoice.paid);
const prior = paid.find((invoice) => invoice.id === mail.priorReply.matchedRef);
const amount = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "EUR",
}).format;

export const refundPrompt = "Two were already paid. Refund them?";

// The signed policy cookie uses 0 for coverage and 1 for referral.
export const refundChoices = [
  {
    label: "Refund both",
    answer: "Refund both paid service invoices for this case.",
  },
  {
    label: "Ask Finance",
    answer: "Refer the paid invoices to Finance before any refund.",
  },
  ...(prior
    ? [
        {
          label: `${amount(prior.gross)} only`,
          answer: `Refund only ${prior.id} (${amount(prior.gross)} incl. VAT). Leave the other invoice for review.`,
        },
      ]
    : []),
];

export function isRefundQuestion(
  caseId: string,
  question: AgentQuestion | undefined,
  steps: InvestigateStepEvent[],
) {
  if (
    caseId !== mail.id ||
    !question ||
    question.answered ||
    !prior ||
    paid.length !== 2
  )
    return false;
  const seen = new Set(
    steps.flatMap((step) => step.rows.map((row) => row.rowId)),
  );
  return (
    paid.every((invoice) => seen.has(invoice.id)) &&
    (question.prompt === refundPrompt ||
      (/\b(?:refund\w*|reimburs\w*|credit notes?)\b/i.test(question.prompt) &&
        (/\bpaid\b/i.test(question.prompt) ||
          paid.every((invoice) => question.prompt.includes(invoice.id)))))
  );
}
