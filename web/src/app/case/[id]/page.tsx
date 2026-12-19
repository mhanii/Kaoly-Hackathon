import { signingReady } from "@/lib/sign";
import { SigningUnavailable } from "@/components/product/Availability";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getJob, getThread, getProposals, getQueue } from "@/lib/engine";
import { queueIds } from "@/lib/queue";
import { readBrain } from "@/components/product/server";
import Case from "@/components/product/Case";
import Investigation from "@/components/product/Investigation";
import mail from "@/brevane/dispute.json";
import { CASE_BY_ID, EMAIL_BY_ID } from "@/lib/agent/data";
type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ investigate?: string }>;
};
async function Content({ params, searchParams }: Props) {
  const { id } = await params;
  if (!/^[\w.-]{1,60}$/.test(id)) notFound();
  const thread = getThread(id);
  const { settings } = await readBrain();
  if (!signingReady()) return <SigningUnavailable />;
  const explore = (await searchParams).investigate;
  const lead = id === mail.id || id === mail.invoices[0].id;
  const investigationId =
    lead && CASE_BY_ID.has(mail.id)
      ? mail.id
      : id === mail.id
        ? mail.invoices[0].id
        : id;
  const summary = CASE_BY_ID.get(investigationId);
  if (
    summary &&
    ((!thread && !queueIds.has(id)) ||
      explore === "1" ||
      ((lead || id === "PLAN-2026-0087") && explore !== "0"))
  ) {
    return (
      <Investigation
        key={id}
        id={investigationId}
        customer={summary.clientName}
        email={
          EMAIL_BY_ID.has(investigationId)
            ? {
                subject: EMAIL_BY_ID.get(investigationId)?.subject ?? "",
                body: EMAIL_BY_ID.get(investigationId)!.body,
              }
            : undefined
        }
        job={thread?.job}
      />
    );
  }
  if (!thread && !queueIds.has(id)) notFound();
  const conflicts =
    thread?.job.checks
      .find((c) => c.kind === "double_booked")
      ?.evidence.map((e) => ({
        id: e.rowId,
        client: getJob(e.rowId)?.client.name ?? e.rowId,
      })) ?? [];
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
      conflicts={conflicts}
      thread={thread}
      item={item}
      initial={thread ? getProposals(id) : item ? [item.proposal] : []}
      next={[...list.slice(idx + 1), ...list.slice(0, idx)]}
      settings={settings}
      investigable={!!summary}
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
