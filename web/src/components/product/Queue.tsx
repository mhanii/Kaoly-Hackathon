"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowRight, ChevronRight, Check, LockKeyhole } from "lucide-react";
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
  source?: string;
  reference?: string;
  contractAmount?: number;
  fitted?: string;
  billed?: string;
  started?: string;
};
type Group = { id: QueueId; amount: number | null; cases: Row[] };

// The same scale for all five groups. One square per pending case, batched
// into one path so large queues don't add thousands of DOM nodes.
function CaseField({ count, capacity }: { count: number; capacity: number }) {
  const rows = Math.max(1, Math.ceil(capacity / 72));
  const marks = Array.from({ length: count }, (_, i) => {
    const x = Math.floor(i / rows) * 3;
    const y = (rows - 1 - (i % rows)) * 3;
    return `M${x} ${y}h2v2h-2Z`;
  });
  return (
    <svg
      className="q-field"
      viewBox={`0 0 216 ${rows * 3}`}
      aria-hidden
      preserveAspectRatio="none"
    >
      <path d={marks.join("")} fill="currentColor" />
    </svg>
  );
}

export default function Queue({
  groups,
  settings,
}: {
  groups: Group[];
  settings: Settings;
}) {
  const { name, owner, date, eur, agent } = useProduct();
  const { decided } = useSession();
  useRuleRefresh();
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(25);
  const [history, setHistory] = useState(false);
  const q = useSearchParams();
  const selected = q.get("group") || q.get("agent");
  const current = groups.find((g) => g.id === selected) ?? groups[0];
  const { id, cases } = current;
  const capacity = Math.max(...groups.map((group) => group.cases.length));
  const shortNames = {
    dispatch: "Visits",
    quotes: "Quotes",
    billing: "Billing",
    renewals: "Renewals",
    reminders: "Overdue",
  };
  const query = normalize(search);
  const rows = cases.filter(
    (c) =>
      !!decided[c.pid] === history &&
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
  const done = cases.filter((c) => decided[c.pid]).length;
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
        <h1>Decision queue</h1>
        <Filter
          value={search}
          set={setSearch}
          label="Customer, team or reference"
        />
      </header>
      <div className="q-layout">
        <nav className="q-fleet" aria-label="Case groups">
          {groups.map((g) => {
            const count = g.cases.filter((c) => !decided[c.pid]).length;
            return (
              <Link
                key={g.id}
                href={"/queue?group=" + g.id}
                prefetch={false}
                aria-label={name(g.id) + " · " + count + " pending"}
                aria-current={id === g.id ? "page" : undefined}
                data-group={g.id}
                scroll={false}
                onNavigate={(event) => {
                  // All five groups are already in the snapshot. Keep the URL shareable without re-signing it.
                  event.preventDefault();
                  if (g.id !== id)
                    window.history.pushState(null, "", "?group=" + g.id);
                  setLimit(25);
                  setSearch("");
                  setHistory(false);
                }}
              >
                {id === g.id && (
                  <svg className="q-orbit" viewBox="0 0 100 100" aria-hidden>
                    {Array.from({ length: 24 }, (_, i) => (
                      <ellipse
                        key={i}
                        cx="50"
                        cy="50"
                        rx={42 + 4 * Math.cos(i * 0.8)}
                        ry={35 + 2 * Math.sin(i)}
                        transform={`rotate(${i * 7.5} 50 50)`}
                      />
                    ))}
                  </svg>
                )}
                <AgentMark agent={g.id} size={78} />
                <b>{count}</b>
                <span className="q-short">{shortNames[g.id]}</span>
                <span className="q-name">{name(g.id)}</span>
                <small>
                  {g.amount == null
                    ? "Unpriced"
                    : g.id === "dispatch"
                      ? "On hold"
                      : eur(g.amount, true) +
                        (g.id === "billing"
                          ? " est."
                          : g.id === "renewals"
                            ? " / year"
                            : " due")}
                </small>
                <CaseField count={count} capacity={capacity} />
              </Link>
            );
          })}
        </nav>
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
                    {decided[c.pid] === "approve" && <Check size={15} />}
                    {decided[c.pid] === "approve" ? "Approved" : "Refused"}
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
