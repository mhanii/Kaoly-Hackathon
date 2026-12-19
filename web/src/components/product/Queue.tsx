"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronDown,
  ArrowRight,
  ChevronRight,
  Check,
  LockKeyhole,
} from "lucide-react";
import { AgentMark } from "@/components/brand/Icons";
import { Button } from "@/components/ui";
import { useSession } from "@/lib/store";
import type { QueueCase, QueueId } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import {
  useProduct,
  branch,
  normalize,
  useRuleRefresh,
  Filter,
  Agent,
} from "./common";
import "./BrainQueue.css";
import "./Queue.css";
type Row = Pick<QueueCase, "id" | "client" | "agency" | "date" | "amount"> & {
  owner: string;
  pid: string;
  decision?: "approve" | "reject";
  source?: string;
  reference?: string;
  contractAmount?: number;
  fitted?: string;
  billed?: string;
  started?: string;
};
type Group = { id: QueueId; amount: number | null; cases: Row[] };

const order: QueueId[] = [
  "reminders",
  "billing",
  "quotes",
  "renewals",
  "dispatch",
];
function problem(id: QueueId, n: number) {
  const singular = n === 1;
  return {
    reminders: singular
      ? "late invoice was never chased."
      : "late invoices were never chased.",
    billing: singular
      ? "Lyon invoice looks too high."
      : "Lyon invoices look too high.",
    quotes: singular
      ? "quote was never written."
      : "quotes were never written.",
    renewals: singular ? "contract needs a look." : "contracts need a look.",
    dispatch: singular
      ? "van may be going out for nothing."
      : "vans may be going out for nothing.",
  }[id];
}
export default function Queue({
  groups,
}: {
  groups: { id: QueueId; pending: string[] }[];
}) {
  useRuleRefresh();
  const { decided } = useSession();
  const rows = groups
    .map(({ id, pending }) => ({
      id,
      count: pending.filter((pid) => !decided[pid]).length,
    }))
    .filter((row) => row.count)
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return (
    <main className="product q-desk q-home">
      <h1>
        {rows.length === 0
          ? "You’re all caught up."
          : rows.length === 1
            ? "1 thing needs you."
            : rows.length + " things need you."}
      </h1>
      <nav className="q-problems" aria-label="Cases to review">
        {rows.map(({ id, count }) => (
          <Link
            key={id}
            href={"/queue?group=" + id}
            prefetch={false}
            data-group={id}
          >
            <AgentMark agent={id} size={90} />
            <b>{count}</b> <span>{problem(id, count)}</span>
            <ArrowRight aria-hidden />
          </Link>
        ))}
      </nav>
      <footer className="q-more">
        <Link href="/planning">Schedule</Link>
        <Link href="/journal">Audit log</Link>
      </footer>
    </main>
  );
}

export function Review({
  item,
  group,
  position,
  total,
  actor,
}: {
  item?: QueueCase;
  group: QueueId;
  position: number;
  total: number;
  actor: string;
}) {
  useRuleRefresh();
  const { decide, decided } = useSession();
  const { date, eur, owner, router } = useProduct();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const path = "/queue?group=" + group;
  const recorded = item && decided[item.proposal.id];
  useEffect(() => {
    if (recorded) router.refresh();
  }, [recorded, router]);
  const bar = (
    <header className="p-between q-review-nav">
      <Link className="p-link" href="/queue" prefetch={false}>
        <ArrowLeft size={18} />
        Queue
      </Link>
      {item && (
        <span>
          {position} of {total}
        </span>
      )}
      <Link className="p-link" href={path + "&view=all"} prefetch={false}>
        See all <ArrowRight size={16} />
      </Link>
    </header>
  );
  if (!item)
    return (
      <main className="product q-desk q-review">
        {bar}
        <h1>You’re all caught up.</h1>
      </main>
    );
  const { proposal, client, amount, id } = item;
  const issue = {
    reminders:
      "They owe " +
      eur(amount ?? 0) +
      " since " +
      date(item.date, true) +
      ". No reminder was ever sent.",
    billing:
      "They were billed " +
      eur(amount ?? 0) +
      " too much, excl. VAT. Their contract seems to cover it.",
    quotes:
      "On " +
      date(item.date, true) +
      ", our technician noted that their old fridge should be replaced. Nobody sent them a quote.",
    renewals:
      "The contract may end on " +
      date(item.date, true) +
      " and no renewal email was found.",
    dispatch:
      "The repair looks complete, but a van is still booked for " +
      date(item.date, true) +
      ".",
  }[group];
  const next = {
    reminders: "Approve and the reminder is ready for accounting to send.",
    billing: "Approve and the invoice is put on hold for accounting to check.",
    quotes: "Approve and sales gets a draft quote to price.",
    renewals: "Approve and the renewal letter is ready to send.",
    dispatch: "Call the customer first. Then approve to cancel the van.",
  }[group];
  async function approve() {
    if (pending || recorded) return;
    setPending(true);
    setError("");
    try {
      const result = await decide(proposal, "approve", actor);
      if (result.action !== "approved") {
        setError(result.summary);
        router.refresh();
        setPending(false);
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not save your decision.",
      );
      setPending(false);
    }
  }
  return (
    <main className="product q-desk q-review">
      {bar}
      <article aria-live="polite" aria-busy={pending}>
        <AgentMark agent={group} size={112} />
        <h1>{client}</h1>
        <p>{issue}</p>
        <p>{next}</p>
        <div className="q-choices">
          <Button disabled={pending || !!recorded} onClick={approve}>
            <Check size={20} />
            {recorded ? "Approved" : pending ? "Approving…" : "Approve"}
          </Button>
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() =>
              router.replace(
                position === total
                  ? "/queue"
                  : path + "&after=" + encodeURIComponent(id),
              )
            }
          >
            Not now
          </Button>
        </div>
        {error && <p role="alert">{error}</p>}
        <details className="q-proof">
          <summary className="p-link">
            <ChevronDown size={17} />
            <span>Show proof</span>
          </summary>
          {proposal.message && <blockquote>{proposal.message}</blockquote>}
          <p>{proposal.why}</p>
          <p>{proposal.rule.text}</p>
          {proposal.evidence.map((e, i) => (
            <div key={i}>
              <strong>{e.quote}</strong>
              <small>
                {e.file} · {e.rowId}
                {e.date && " · " + date(e.date, true)}
              </small>
            </div>
          ))}
          <small>
            {proposal.rule.id} · {owner(proposal.owner.name)}
          </small>
          <div className="p-between">
            <Agent id={group} />
            <Link
              className="p-link"
              href={"/case/" + encodeURIComponent(id) + "?investigate=0"}
            >
              Full case <ArrowRight size={16} />
            </Link>
          </div>
        </details>
      </article>
    </main>
  );
}

export function QueueTable({
  current,
  settings,
}: {
  current: Group;
  settings: Settings;
}) {
  const { name, owner, date, eur, agent } = useProduct();
  const { decided } = useSession();
  useRuleRefresh();
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(25);
  const [history, setHistory] = useState(false);
  const { id, cases } = current;
  const decision = (c: Row) => decided[c.pid] ?? c.decision;
  const query = normalize(search);
  const rows = cases.filter(
    (c) =>
      !!decision(c) === history &&
      (!query ||
        normalize(
          [
            c.client,
            c.id,
            c.reference,
            c.source,
            c.owner,
            owner(c.owner),
            branch(c.agency),
            c.agency,
          ].join(" "),
        ).includes(query)),
  );
  const caption = {
    dispatch: "Repair appears complete. Confirm before cancelling.",
    quotes: "Replacement recommended. No linked quote or price.",
    billing: "Check each invoice against its contract before issuing credit.",
    renewals:
      "Estimated expiry within " +
      settings.renewalDays +
      " days. No renewal email found.",
    reminders: "Past due, incl. VAT. Zero reminders recorded.",
  }[id];
  const done = cases.filter((c) => decision(c)).length;
  const amount =
    current.amount !== null && id !== "dispatch" ? current.amount : null;
  const amountLabel = {
    dispatch: "flagged return visits",
    quotes: "reports without quotes",
    billing: "estimated excess excl. VAT",
    renewals: "annual fees excl. VAT",
    reminders: "outstanding balance",
  }[id];
  return (
    <main className="product q-desk">
      <header className="p-between p-heading">
        <div>
          <Link className="p-link" href={"/queue?group=" + id} prefetch={false}>
            <ArrowLeft size={16} />
            Review one at a time
          </Link>
          <h1>{name(id)}</h1>
        </div>
        <Filter
          value={search}
          set={setSearch}
          label="Customer, team or reference"
        />
      </header>
      <div className="q-layout">
        <section className="q-list" aria-label={name(id)}>
          <header className="q-summary">
            <div>
              <h2>
                <span>{amount !== null ? eur(amount) : cases.length}</span>{" "}
                {amountLabel}
              </h2>
              <p>{caption}</p>
            </div>
            <div className="q-tools">
              <Agent id={id} />
              {id === "billing" && (
                <Link href="/case/M033418" className="p-link">
                  Investigate the “Again” email <ArrowRight size={16} />
                </Link>
              )}
            </div>
          </header>
          {(query || history || done > 0) && (
            <div className="p-between q-results">
              <p role="status">
                {rows.length} {history ? "decided" : "pending"}{" "}
                {rows.length === 1 ? "case" : "cases"}
                {query && " matching your search"}
              </p>
              {(history || done > 0) && (
                <button
                  className="p-link q-mode"
                  onClick={() => {
                    setHistory(!history);
                    setLimit(25);
                  }}
                >
                  {history
                    ? "Show pending"
                    : "Show decisions" + " (" + done + ")"}{" "}
                  <ArrowRight size={16} />
                </button>
              )}
            </div>
          )}
          <div className="q-line q-titles">
            <span>Customer</span>
            <span>Source record</span>
            <span>Decision by</span>
            <span>
              {
                {
                  dispatch: "Visit",
                  quotes: "Report",
                  billing: "Invoice",
                  renewals: "Est. end",
                  reminders: "Due date",
                }[id]
              }
            </span>
            <span>
              {history
                ? "Decision"
                : {
                    billing: "Est. excess",
                    renewals: "Annual fee",
                    reminders: "Balance",
                    quotes: "Pricing",
                    dispatch: "Status",
                  }[id]}
            </span>
          </div>
          {rows.slice(0, limit).map((c) => (
            <Link
              className="q-line q-item"
              key={c.id}
              href={"/case/" + encodeURIComponent(c.id)}
              prefetch={false}
            >
              <span>
                <strong>{c.client}</strong>
                <small>
                  {branch(c.agency)} · {agent(id)}
                </small>
              </span>
              <span className="q-record">
                <span>{c.reference ?? c.id}</span>
                <small>{c.source}</small>
              </span>
              <span>{owner(c.owner)}</span>
              <span>{date(c.date, true)}</span>
              <span>
                {history ? (
                  <>
                    {decision(c) === "approve" && <Check size={15} />}
                    {decision(c) === "approve" ? "Approved" : "Refused"}
                  </>
                ) : c.amount != null ? (
                  eur(c.amount)
                ) : id === "dispatch" ? (
                  <span className="p-block">
                    <LockKeyhole size={14} />
                    On hold
                  </span>
                ) : (
                  "Unpriced"
                )}
              </span>
              <ChevronRight size={16} />
              {c.source && (
                <span className="q-evidence">
                  {c.source} / {c.reference ?? c.id}
                  {c.fitted && ` · Part fitted ${date(c.fitted, true)}`}
                  {c.billed && ` · Billed ${date(c.billed, true)}`}
                  {c.started && ` · Term started ${date(c.started, true)}`}
                  {id === "billing" &&
                    c.contractAmount != null &&
                    c.amount != null &&
                    ` · Billed ${eur(c.contractAmount + c.amount)} · Contract ${eur(c.contractAmount)} excl. VAT`}
                  {id === "quotes" && " · Replacement recommended"}
                  {id === "reminders" && " · No reminders recorded"}
                </span>
              )}
            </Link>
          ))}
          {!rows.length && (
            <div className="p-empty">
              {search ? (
                <button className="p-link" onClick={() => setSearch("")}>
                  No matches. Clear search
                </button>
              ) : history ? (
                "No decisions yet."
              ) : (
                "Nothing waiting for review."
              )}
            </div>
          )}
          {limit < rows.length && (
            <div className="p-empty">
              <Button variant="secondary" onClick={() => setLimit(limit + 25)}>
                Show more · {limit} / {rows.length}
              </Button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
