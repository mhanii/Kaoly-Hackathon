import allowed from "../brevane/repeat-reminders.json" with { type: "json" };
import type { QueueCase, QueueId } from "./types.ts";

const repeats = new Set(allowed);
export const agents = [
  "reminders",
  "renewals",
  "billing",
  "dispatch",
  "quotes",
] as const;
export const cap = 5;
export const holdMs = 30_000;
export type Grant = { mode: "ask" | "auto" | "off"; limit: number };
export type Grants = Partial<Record<QueueId, Grant>>;
export type Control = {
  grants: Grants;
  version: number;
  held: string[];
  remainingMs: number;
  used: number;
};
export type Preview = {
  token: string;
  automatic: string[];
  manual: string[];
  below: number;
};
export const initialGrant: Grant = { mode: "ask", limit: 200 };

// No cancellation, refund, disputed invoice, unpriced quote, new contact
// or inferred renewal can leave human review. Even the approved output
// here is an internal draft; this module has no transport.
export function previewAutonomy(
  cases: QueueCase[],
  grant: Grant,
  seen: Set<string>,
  used: number,
) {
  const automatic: string[] = [];
  const manual: string[] = [];
  let below = 0;
  for (const c of cases) {
    if (seen.has(c.proposal.id)) continue;
    const priced = c.amount !== null && c.amount > 0 && c.amount < grant.limit;
    if (priced) below++;
    if (
      grant.mode === "auto" &&
      priced &&
      c.groupId === "reminders" &&
      c.proposal.kind === "customer_message" &&
      c.proposal.rule.id === "R-REMIND" &&
      repeats.has(c.id) &&
      automatic.length + used < cap
    )
      automatic.push(c.id);
    else manual.push(c.id);
  }
  return { automatic, manual, below };
}
