import { signingReady } from "@/lib/sign";
import { SigningUnavailable } from "@/components/product/Availability";
import { Suspense } from "react";
import { getQueue } from "@/lib/engine";
import { readBrain } from "@/components/product/server";
import Queue from "@/components/product/Queue";
async function Content() {
  const brain = await readBrain();
  if (!signingReady()) return <SigningUnavailable />;
  const groups = getQueue(brain.settings).map((g) => ({
    id: g.id,
    amount: g.amount,
    cases: g.cases.map(({ id, client, agency, date, amount, proposal }) => ({
      id,
      client,
      agency,
      date,
      amount,
      owner: proposal.owner.name,
      pid: proposal.id,
      // Keep signed proposals and full case histories on the server.
      source: proposal.evidence[0]?.file,
      ...(g.id === "dispatch" && {
        reference: proposal.evidence[0]?.rowId,
        fitted: proposal.evidence[1]?.date,
        billed: proposal.evidence[2]?.date,
      }),
      ...(g.id === "billing" && { contractAmount: proposal.amountHt }),
      ...(g.id === "renewals" && { started: proposal.evidence[0]?.date }),
    })),
  }));
  return <Queue groups={groups} settings={brain.settings} />;
}
export default function Page() {
  return (
    <Suspense fallback={<main aria-busy>…</main>}>
      <Content />
    </Suspense>
  );
}
