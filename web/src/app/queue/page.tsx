import { Suspense } from "react";
import { io } from "next/cache";
import { cookies, headers } from "next/headers";
import { signingReady } from "@/lib/sign";
import { SigningUnavailable } from "@/components/product/Availability";
import { getQueue } from "@/lib/engine";
import { readSession, WS_COOKIE, ACTOR_COOKIE } from "@/lib/access/server";
import {
  DEFAULT_ACTOR_ID,
  PEOPLE_BY_ID,
  checkPermission,
  actionForProposal,
  effectiveBranch,
} from "@/lib/access/policy";
import { getBrainState, listDecisions } from "@/lib/db/index";
import { defaults } from "@/lib/settings";
import Queue, { QueueTable, Review } from "@/components/product/Queue";

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
async function Content({ searchParams }: Props) {
  await io();
  const [jar, query] = await Promise.all([cookies(), searchParams]);
  if (!signingReady()) return <SigningUnavailable />;
  // A read-only first visit cannot set cookies. Don't create a throwaway workspace.
  const session = jar.has(WS_COOKIE) || jar.has(ACTOR_COOKIE)
    ? readSession({ headers: await headers() })
    : null;
  if (session?.forged) return <main role="alert">Please refresh your session.</main>;
  const actor = session?.actor ?? PEOPLE_BY_ID.get(DEFAULT_ACTOR_ID)!;
  const settings = session ? getBrainState(session.workspaceId).settings : defaults;
  const decisions = session ? listDecisions(session.workspaceId) : {};
  // Match /api/decide before sending any cases or totals to the browser.
  const groups = getQueue(settings)
    .map(({ id, cases }) => ({
      id,
      cases: cases.filter(
        ({ proposal, agency }) =>
          checkPermission(actor, actionForProposal(proposal), {
            branch: effectiveBranch(proposal, agency, settings),
            amountHt: proposal.amountHt,
            settings,
          }).allowed,
      ),
    }))
    .filter((group) => group.cases.length);
  const current = groups.find((g) => g.id === (query.group || query.agent));
  if (!current)
    return (
      <Queue
        groups={groups.map((g) => ({
          id: g.id,
          pending: g.cases
            .filter((c) => !decisions[c.proposal.id])
            .map((c) => c.proposal.id),
        }))}
      />
    );
  const { id, cases } = current;
  if (query.view === "all") {
    const amount =
      id === "quotes" || id === "dispatch"
        ? null
        : cases.reduce((total, c) => total + (c.amount ?? 0), 0);
    const rows = cases.map(
      ({ id: caseId, client, agency, date, amount, proposal }) => ({
        id: caseId,
        client,
        agency,
        date,
        amount,
        owner: proposal.owner.name,
        pid: proposal.id,
        decision: decisions[proposal.id],
        source: proposal.evidence[0]?.file,
        ...(id === "dispatch" && {
          reference: proposal.evidence[0]?.rowId,
          fitted: proposal.evidence[1]?.date,
          billed: proposal.evidence[2]?.date,
        }),
        ...(id === "billing" && { contractAmount: proposal.amountHt }),
        ...(id === "renewals" && { started: proposal.evidence[0]?.date }),
      }),
    );
    return (
      <QueueTable
        key={id}
        current={{ id, amount, cases: rows }}
        settings={settings}
      />
    );
  }
  // Only the current case needs a signed proposal. A skip is a cursor, never a decision.
  const start = cases.findIndex((c) => c.id === query.after) + 1;
  const ordered = [...cases.slice(start), ...cases.slice(0, start)];
  const item = ordered.find((c) => !decisions[c.proposal.id]);
  return (
    <Review
      key={item?.proposal.id ?? id}
      group={id}
      item={item}
      actor={actor.name}
      position={item ? cases.indexOf(item) + 1 : 0}
      total={cases.length}
    />
  );
}
export default function Page(props: Props) {
  return (
    <Suspense
      fallback={
        <main className="product q-desk" aria-busy>
          Loading queue…
        </main>
      }
    >
      <Content {...props} />
    </Suspense>
  );
}
