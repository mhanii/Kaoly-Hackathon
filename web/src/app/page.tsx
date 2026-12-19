import { Suspense } from "react";
import { connection } from "next/server";
import { readBrain } from "@/components/product/server";
import { getQueue } from "@/lib/engine";
import { signingReady } from "@/lib/sign";
import { prepareDocument } from "@/components/product/prepare";
import { dispute, lead } from "@/components/home/dispute";
import { Hero } from "@/components/home/Hero";
import { Proof, NoProof } from "@/components/home/Proof";
import { Agents } from "@/components/home/Agents";
import "@/components/home/home.css";

async function LiveCase() {
  // The signing secret exists only at run time: never prerender this part.
  await connection();
  const { settings } = await readBrain();
  if (!signingReady())
    return (
      <div id="cases">
        <NoProof />
      </div>
    );
  const groups = getQueue(settings);
  // Only one signed invoice hold goes to the browser, never the full export.
  const item = groups
    .find((g) => g.id === "billing")
    ?.cases.find(
      (c) =>
        c.id === lead?.id &&
        c.proposal.kind === "block_invoice" &&
        c.proposal.amountHt === 0 &&
        c.proposal.evidence.some(
          (e) => e.file === "contrats_maintenance" && e.quote === "Premium",
        ),
    );
  return (
    <Proof
      groups={groups.map(({ id, count, amount }) => ({ id, count, amount }))}
      item={item}
      preview={
        item ? await prepareDocument(item.client, dispute.body) : undefined
      }
    />
  );
}

export default function Page() {
  return (
    <main className="foyer" id="top">
      <div className="foyer-runway">
        <Hero />
        <Suspense fallback={<div className="foyer-proof" aria-busy="true" />}>
          <LiveCase />
        </Suspense>
      </div>
      <Agents />
    </main>
  );
}
