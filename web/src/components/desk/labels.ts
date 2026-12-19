import type { Proposal, ThreadEvent } from "@/lib/types";

const titles: Record<Proposal["kind"], string> = {
  cancel_visit: "Cancel this return visit",
  close_job: "Close this job",
  draft_invoice: "Review draft invoice",
  block_invoice: "Review corrected invoice",
  draft_quote: "Prepare replacement quote",
  warranty_claim: "Claim manufacturer warranty",
  customer_message: "Contact the customer",
  order_part: "Arrange the spare part",
};
const rules: Record<string, string> = {
  "R-RETOUR-FAIT":
    "The same part was fitted and the fault resolved after the first visit. Confirm with the customer before cancelling.",
  "R-PIECE-EN-STOCK":
    "The branch has the part. The return visit can be scheduled.",
  "R-PIECE-ABSENTE":
    "The part is missing from both branch and van. Order it before scheduling.",
  "R-CONTRAT-ECHU": "Confirm or bill visits after contract expiry.",
  "R-FACTURE-2026":
    "2026 rates include a fixed travel fee and half-hour labour units with a one-hour minimum. Parts use catalogue prices. Return visits incur no second travel fee.",
  "R-CONTRAT-COUVERTURE":
    "All plans cover travel. Confort and Premium cover labour. Premium also covers parts.",
  "R-CLOTURE":
    "The technician reported a successful repair. The job can be closed.",
  "R-DEVIS-REMPLACEMENT":
    "When a technician recommends replacement, prepare a quote for the customer.",
  "R-COMMANDE-PIECE": "Reserve or order the identified catalogue part.",
  "R-GARANTIE":
    "For eligible parts, claim purchase price plus €65 labour within 60 days.",
  "R-CLIENT-ABSENT":
    "Charge travel for missed appointments only if the customer has no contract.",
};
export function proposalTitle(p: Proposal, lang: string) {
  return lang === "fr" ? p.title : titles[p.kind];
}
export function ruleText(p: Proposal, lang: string) {
  return lang === "fr" ? p.rule.text : (rules[p.rule.id] ?? p.rule.text);
}
const events: Record<ThreadEvent["kind"], string> = {
  call: "Customer request",
  visit: "Service visit",
  part: "Part fitted",
  return: "Return visit",
  quote: "Quote",
  invoice: "Invoice",
  payment: "Payment",
  planned: "Scheduled visit",
  note: "Technician note",
  decision: "Decision",
};
export function eventTitle(e: ThreadEvent, lang: string) {
  return lang === "fr" ? e.title : events[e.kind];
}
