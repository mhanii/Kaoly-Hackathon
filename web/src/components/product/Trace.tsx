"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ArrowUpRight,
  Mail,
  ReceiptText,
  ShieldCheck,
  Phone,
  Wrench,
  Package,
  BookOpen,
  ScrollText,
  CalendarDays,
  Users,
} from "lucide-react";
import Horse from "@/components/brand/Horse";
import type {
  AgentSystem,
  AgentToolRow,
  InvestigateResultEvent,
  InvestigateStepEvent,
} from "@/lib/agent/types";
import mail from "@/brevane/dispute.json";
import { useProduct, type T } from "./common";

function systems(t: T) {
  return {
    emails: [Mail, t("Courriels", "Inbox")],
    planning: [CalendarDays, t("Planning", "Schedule")],
    paris_field: [Wrench, t("Terrain Paris", "Paris field")],
    lyon_sheets: [ScrollText, t("Bons Lyon", "Lyon sheets")],
    finance: [ReceiptText, t("Factures", "Invoices")],
    contracts: [ShieldCheck, t("Contrats", "Contracts")],
    aircall: [Phone, t("Appels", "Calls")],
    stock: [Package, t("Stock", "Stock")],
    catalogue: [BookOpen, t("Prix", "Prices")],
    rules: [BookOpen, t("Règles", "Rules")],
    crm: [Users, "CRM"],
  } as const satisfies Record<AgentSystem, readonly [typeof Mail, string]>;
}

export function SourceRow({ row }: { row: AgentToolRow }) {
  const { date } = useProduct();
  return (
    <details className="i-source">
      <summary>
        <ChevronDown size={15} />
        <span>{row.label || row.rowId}</span>
        <code>{row.rowId}</code>
      </summary>
      <small>
        {row.file} · {row.branch}
        {row.date && /^\d{4}-\d\d-\d\d/.test(row.date)
          ? " · " + date(row.date, true)
          : ""}
      </small>
      {row.quote && <blockquote>{row.quote}</blockquote>}
      {row.fields && (
        <dl>
          {Object.entries(row.fields).map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{value == null ? "—" : String(value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </details>
  );
}

type TraceProps = {
  steps: InvestigateStepEvent[];
  result?: InvestigateResultEvent;
  running: boolean;
  lead: boolean;
};

/** Every stop, including an empty lookup, corresponds to one tool event. */
export function Trace({ steps, result, running, lead }: TraceProps) {
  const { t } = useProduct();
  const [selected, setSelected] = useState<number | null>(null);
  const mapping = systems(t);
  const stations: AgentSystem[] = Array.from(
    new Set(steps.map((step) => step.system)),
  );
  const active = steps.find((s) => s.n === selected) ?? steps.at(-1);
  const at = active ? stations.indexOf(active.system) : 0;
  const track = useRef<HTMLDivElement>(null);
  const focus = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!focus.current || !track.current) return;
    const box = track.current.parentElement!;
    box.scrollTo({
      left:
        focus.current.offsetLeft -
        (box.clientWidth - focus.current.offsetWidth) / 2,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }, [at, stations.length]);
  if (result)
    return lead ? (
      <section className="i-trace">
        <InvoiceClash steps={steps} result={result} />
      </section>
    ) : null;
  if (!active)
    return running ? (
      <div className="i-await">
        <Horse size={64} state="thinking" />
        <p>{t("Recherche des sources…", "Looking up sources…")}</p>
      </div>
    ) : null;
  const chosen = selected !== null;
  return (
    <section className="i-trace">
      <div className="i-stations">
        <div
          ref={track}
          className="i-track"
          style={{
            gridTemplateColumns: `repeat(${stations.length},minmax(0,1fr))`,
            minWidth: `${stations.length * 58}px`,
          }}
        >
          <div
            className="i-runner"
            style={{ left: `${((at + 0.5) * 100) / stations.length}%` }}
          >
            <Horse size={68} state={running ? "thinking" : "found"} />
          </div>
          {stations.map((system, index) => {
            const [Icon, title] = mapping[system] ?? mapping.crm;
            const events = steps.filter((step) => step.system === system);
            return (
              <button
                key={system}
                ref={system === active.system ? focus : undefined}
                style={{ animationDelay: index * 80 + "ms" }}
                aria-current={system === active.system ? "step" : undefined}
                title={title}
                onClick={() => setSelected(events.at(-1)!.n)}
              >
                <Icon size={19} />
                <span>{title}</span>
                <b>
                  {
                    new Set(events.flatMap((e) => e.rows.map((r) => r.rowId)))
                      .size
                  }
                </b>
              </button>
            );
          })}
        </div>
      </div>
      {lead && <InvoiceClash steps={steps} result={result} />}
      <div className="i-lookup" key={active.n}>
        <div className="p-between">
          <strong>{active.why}</strong>
          {chosen && (
            <button className="p-link" onClick={() => setSelected(null)}>
              {running ? t("Direct", "Live") : t("Fermer", "Close")}
            </button>
          )}
        </div>
        <p>{active.found}</p>
        {active.rows.slice(0, chosen ? undefined : 3).map((row, i) => (
          <SourceRow row={row} key={row.rowId + i} />
        ))}
        {!chosen && active.rows.length > 3 && (
          <button className="p-link" onClick={() => setSelected(active.n)}>
            {t("Voir les lignes", "Show all rows")} · {active.rows.length}
          </button>
        )}
      </div>
    </section>
  );
}

export function Steps({
  steps,
  running,
}: Pick<TraceProps, "steps" | "running">) {
  const { t } = useProduct();
  const mapping = systems(t);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    const rail = list.current;
    if (rail && !rail.querySelector("details[open]"))
      rail.scrollTop = rail.scrollHeight;
  }, [steps.length]);
  if (!steps.length) return null;
  return (
    <details className="i-log" open={running}>
      <summary>
        <ChevronDown size={16} />
        Churro’s steps
      </summary>
      <small>
        {steps.length} lookups ·{" "}
        {
          new Set(
            steps.flatMap((s) => s.rows.map((r) => r.file + ":" + r.rowId)),
          ).size
        }{" "}
        source rows
      </small>
      <ol ref={list}>
        {steps.map((step, index) => (
          <li key={step.n}>
            <details>
              <summary>
                <code>{String(index + 1).padStart(2, "0")}</code>
                <span>
                  <strong>{mapping[step.system]?.[1] ?? step.system}</strong>
                  {step.why}
                </span>
                <ChevronDown size={15} />
              </summary>
              <p>{step.found}</p>
              {step.rows.map((row, i) => (
                <SourceRow row={row} key={row.rowId + i} />
              ))}
            </details>
          </li>
        ))}
      </ol>
    </details>
  );
}

function InvoiceClash({ steps, result }: Pick<TraceProps, "steps" | "result">) {
  const { t, eur, date } = useProduct();
  const rows = steps.flatMap((s) => s.rows);
  // Only join exact returned rows to the original accounting export.
  const seen = new Set(rows.map((r) => r.rowId));
  const charges = mail.invoices.filter((r) => seen.has(r.id));
  if (!charges.length) return null;
  const prior = charges.find((r) => r.id === mail.priorReply.matchedRef);
  const complaint = rows.find((r) => r.rowId === mail.priorReply.thread);
  const reply = rows.find((r) => r.rowId === mail.priorReply.id);
  const sum = (paid: boolean) =>
    charges
      .filter((r) => !!r.paid === paid)
      .reduce((n, r) => n + Math.round(r.gross * 100), 0) / 100;
  return (
    <div className="i-bills">
      <div className="p-between">
        <h2>
          {charges.length === 1
            ? t("La facture contestée", "Disputed invoice")
            : t("Une facture signalée. ", "One reported. ") +
              charges.length +
              t(" trouvées.", " found.")}
        </h2>
        <small>
          <span style={{ whiteSpace: "nowrap" }}>incl. VAT</span>
        </small>
      </div>
      <div className="i-sheets">
        {charges.map((row, i) => {
          const verdict = result?.invoiceVerdicts?.find(
            (v) =>
              v.invoiceId === row.id &&
              v.rowIds.includes(row.id) &&
              v.rowIds.every((id) => seen.has(id)),
          );
          const question = verdict
            ? verdict.verdict === "ask_human"
            : !!result?.question &&
              !result.question.answered &&
              row.sheet === "LY25-4997" &&
              seen.has(row.sheet);
          return (
            <details
              key={row.id}
              data-verdict={verdict?.verdict}
              data-warning={question}
              style={{ animationDelay: `${i * 140}ms` }}
            >
              <summary>
                <span>
                  {row.id}
                  <ArrowUpRight size={14} />
                </span>
                <strong>{eur(row.gross)}</strong>
                <span>{row.paid ? "Paid" : "Unpaid"}</span>
                {result && (
                  <b className="i-verdict">
                    {verdict
                      ? {
                          proven_wrong: "Overcharged",
                          not_proven: "Not proven",
                          ask_human: "Needs review",
                          correct: "Correct",
                        }[verdict.verdict]
                      : question
                        ? "Needs review"
                        : "No verdict"}
                  </b>
                )}
              </summary>
              {verdict && (
                <small className="i-reason">
                  {verdict.reason}
                  <code>{verdict.rowIds.join(" · ")}</code>
                </small>
              )}
              <small>
                {date(row.date, true)} · {row.sheet}
              </small>
              {question && !verdict && (
                <small>
                  {t("« Problème d’utilisation »", "“Usage problem”")}
                </small>
              )}
              <small>
                {row.paid
                  ? t("Réglée le ", "Paid ") + date(row.paid, true)
                  : t("Échéance ", "Due ") + date(row.due, true)}
              </small>
              <small>
                {eur(row.net)} {t("HT", "excl. VAT")}
              </small>
            </details>
          );
        })}
      </div>
      {prior?.paid && complaint?.date && reply?.date && (
        <section className="i-again">
          <blockquote>“We will get back to you.”</blockquote>
          <details>
            <summary>
              <ChevronDown size={16} />
              Why “again”? · May 2025
            </summary>
            <ol>
              <li>
                <time>{date(complaint.date, true)}</time>Customer disputed the
                charge<code>{complaint.rowId}</code>
              </li>
              <li>
                <time>{date(prior.paid, true)}</time>Invoice paid
                <code>{prior.id}</code>
              </li>
              <li>
                <time>{date(reply.date, true)}</time>Accounting promised a reply
                <code>{reply.rowId}</code>
              </li>
            </ol>
            <p>No later reply found in the exported thread.</p>
          </details>
        </section>
      )}
      {charges.length > 1 && (
        <div className="i-totals">
          <span>
            {t("Impayé", "Unpaid")} <strong>{eur(sum(false))}</strong>
          </span>
          <span>
            {t("Déjà payé", "Already paid")} <strong>{eur(sum(true))}</strong>
          </span>
        </div>
      )}
    </div>
  );
}
