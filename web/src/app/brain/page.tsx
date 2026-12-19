import { signingReady } from "@/lib/sign";
import { SigningUnavailable } from "@/components/product/Availability";
import { Suspense } from "react";
import { readBrain } from "@/components/product/server";
import BrainEditor from "@/components/product/BrainEditor";
async function Content() {
  const state = await readBrain();
  if (!signingReady()) return <SigningUnavailable />;
  return <BrainEditor state={state} />;
}
export default function Page() {
  return (
    <Suspense fallback={<main aria-busy>…</main>}>
      <Content />
    </Suspense>
  );
}
