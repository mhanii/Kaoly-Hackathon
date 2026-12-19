import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getThread, getProposals, getQueue } from "@/lib/engine";
import { queueIds } from "@/lib/queue";
import { readBrain } from "@/components/product/server";
import Case from "@/components/product/Case";
type Props = { params: Promise<{ id: string }> };
async function Content({ params }: Props) {
  const { id } = await params;
  const thread = getThread(id);
  if (!thread && !queueIds.has(id)) notFound();
  const { settings } = await readBrain();
  const group = getQueue(settings).find((g) =>
    g.cases.some((c) => c.id === id),
  );
  const item = group?.cases.find((c) => c.id === id);
  const list =
    group?.cases.map((c) => ({ id: c.id, pid: c.proposal.id })) ?? [];
  const idx = list.findIndex((c) => c.id === id);
  return (
    <Case
      key={id}
      thread={thread}
      item={item}
      initial={thread ? getProposals(id) : item ? [item.proposal] : []}
      next={[...list.slice(idx + 1), ...list.slice(0, idx)]}
      settings={settings}
    />
  );
}
export default function Page(props: Props) {
  return (
    <Suspense fallback={<main aria-busy>…</main>}>
      <Content {...props} />
    </Suspense>
  );
}
