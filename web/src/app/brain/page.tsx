import { Suspense } from "react";
import { readBrain } from "@/components/product/server";
import BrainEditor from "@/components/product/BrainEditor";
async function Content() {
  return <BrainEditor state={await readBrain()} />;
}
export default function Page() {
  return (
    <Suspense fallback={<main aria-busy>…</main>}>
      <Content />
    </Suspense>
  );
}
