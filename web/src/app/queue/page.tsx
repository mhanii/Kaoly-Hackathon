import { Suspense } from "react";
import { getQueue } from "@/lib/engine";
import { readBrain } from "@/components/product/server";
import Queue from "@/components/product/Queue";
async function Content() {
  const brain = await readBrain();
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
