import dispute from "@/brevane/dispute.json";
import type { prepareDocument } from "@/components/product/prepare";

export type Preview = Awaited<ReturnType<typeof prepareDocument>>;
// The email names the disputed invoice, not necessarily the largest in EBP.
export const lead = dispute.invoices.find(({ id }) =>
  dispute.subject.includes(id),
);
export { dispute };
