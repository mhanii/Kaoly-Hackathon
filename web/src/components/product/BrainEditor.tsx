"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  History,
  LockKeyhole,
  PencilLine,
  ShieldCheck,
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui";
import { AGENTS } from "@/components/desk/agents";
import BrainGate from "./BrainGate";
import { recordBrain, useSession } from "@/lib/store";
import type { AuditEntry } from "@/lib/types";
import type { Brain, Change, Setting, Preview, Guidance } from "@/lib/brain";
import { useProduct, useRuleRefresh } from "./common";
import Autonomy, { parseAutonomy, type Request } from "./Autonomy";
import BrainCore from "./BrainCore";
import "./BrainQueue.css";
import "./brain.css";

type Offer = { kind: "change"; token: string; preview: Preview };
type Action =
  | { action: "interpret"; text: string }
  | { action: "apply"; token: string }
  | { action: "undo"; version: number };
type Reader = { readBy: "rules" | "ai"; model?: string; answer?: string; checks?: string[] };
type Result = { state: Brain; entry?: AuditEntry } & Partial<Reader> & (
  Offer | Guidance | { kind?: undefined }
);
const rules: Setting[] = [
  "approvalLimit",
  "lyonDisputes",
  "reminderDays",
  "renewalDays",
];

function useLabels() {
  const { eur } = useProduct();
  const label = {
    approvalLimit: "CFO review",
    lyonDisputes: "Lyon disputes",
    reminderDays: "First reminder",
    renewalDays: "Renewal review",
  };
  function value(key: Setting, v: string | number) {
    const days = v + (v === 1 ? " day" : " days");
    switch (key) {
      case "approvalLimit":
        return "Above " + eur(Number(v));
      case "reminderDays":
        return days + " overdue";
      case "renewalDays":
        return days + " before expiry";
      case "lyonDisputes":
        return v + " accounting";
    }
  }
  function sentence(change: Change) {
    switch (change.key) {
      case "lyonDisputes":
        return `Send Lyon disputes to ${change.value} accounting.`;
      case "approvalLimit":
        return `Invoices above ${eur(change.value)} go to the CFO.`;
      case "reminderDays":
        return `Review reminders after ${change.value} ${change.value === 1 ? "day" : "days"}.`;
      case "renewalDays":
        return `Review renewals ${value(change.key, change.value)}.`;
    }
  }
  return { label, value, sentence };
}
function Transfers({
  preview,
  applied,
  reversed,
}: {
  preview: Preview;
  applied: boolean;
  reversed: boolean;
}) {
  const { owner, eur, date } = useProduct();

  const [expanded, setExpanded] = useState<string | null>(null);
  const routes = new Map<string, Preview["affected"]>();
  for (const row of preview.affected) {
    const key = row.from + ">" + row.to;
    if (!routes.has(key)) routes.set(key, []);
    routes.get(key)!.push(row);
  }
  if (!routes.size) return <p className="p-empty">No cases change queues.</p>;
  return (
    <div className="b-routes">
      {[...routes].map(([key, rows]) => {
        const { from, to } = rows[0];
        const n = rows.length;
        const visible = routes.size === 1 ? 2 : 1;
        const open = expanded === key;
        const listId =
          "cases-" +
          from?.replaceAll(" ", "-") +
          "-" +
          to?.replaceAll(" ", "-");
        return (
          <div key={key} className="b-route">
            <div className="b-label">
              <span className="b-count">
                {owner(reversed ? to : from)} → {owner(reversed ? from : to)} ·{" "}
                {n} {n === 1 ? "case" : "cases"}
              </span>
              {n > visible && (
                <button
                  className="p-link"
                  aria-expanded={open}
                  aria-controls={listId}
                  onClick={() => setExpanded(open ? null : key)}
                >
                  {open ? "Show less" : "View all"}
                  <ChevronDown size={15} />
                </button>
              )}
            </div>
            <div
              className="b-samples"
              id={listId}
              tabIndex={open ? 0 : undefined}
            >
              {(open ? rows : rows.slice(0, visible)).map((row) => {
                const active = applied ? row.to : row.from;
                const content = (
                  <>
                    <span>
                      {row.client}
                      {open && (
                        <small>
                          {date(row.date, true)} · {row.id}
                        </small>
                      )}
                    </span>
                    <span>
                      {row.amount !== null && eur(row.amount)}
                      {active && <ArrowUpRight size={15} />}
                    </span>
                  </>
                );
                return active ? (
                  <Link
                    key={row.id}
                    href={"/case/" + encodeURIComponent(row.id)}
                    prefetch={false}
                  >
                    {content}
                  </Link>
                ) : (
                  <div key={row.id}>{content}</div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
export default function BrainEditor({ state }: { state: Brain }) {
  const { journal } = useSession();
  const coverage = journal.findLast((e) => e.ruleId === "B-coverage");
  useRuleRefresh();
  const { date, time, owner, router } = useProduct();
  const { label, value, sentence } = useLabels();
  const [autonomy, setAutonomy] = useState<Request>();
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const conversation = useRef<{ role: "user" | "assistant"; content: string }[]>([]);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [question, setQuestion] = useState<Guidance | null>(null);
  const [pending, setPending] = useState<Action["action"] | null>(null);
  const [error, setError] = useState("");
  const [reader, setReader] = useState<Reader | null>(null);
  const [restored, setRestored] = useState<{
    at: string;
    preview: Preview;
  } | null>(null);
  const [saved, setSaved] = useState<{
    at: string;
    preview: Preview;
    id: string;
  } | null>(null);
  // Use the confirmed response immediately; the next server snapshot takes
  // precedence, including when another tab resets the demo back to v1.
  const [revision, setRevision] = useState<{
    base: Brain;
    result: Brain;
  } | null>(null);
  const {
    settings: s,
    version,
    history,
  } = revision?.base === state ? revision.result : state;
  const applied = saved !== null && saved.at === history[0]?.at;
  const reversed = restored !== null && restored.at === history[0]?.at;
  const preview = applied
    ? saved.preview
    : reversed
      ? restored.preview
      : offer?.preview;
  const stale = offer && offer.preview.version !== version;
  const city = s.lyonDisputes === "Paris" ? "Lyon" : "Paris";
  const limit = s.approvalLimit === 4000 ? 3000 : 4000;
  const examples: Record<Setting, Change> = {
    lyonDisputes: { key: "lyonDisputes", value: city },
    approvalLimit: { key: "approvalLimit", value: limit },
    reminderDays: {
      key: "reminderDays",
      value: s.reminderDays === 30 ? 7 : 30,
    },
    renewalDays: { key: "renewalDays", value: s.renewalDays === 90 ? 60 : 90 },
  };
  function edit(input: string) {
    setText(input);
    setReader(null);
    setOffer(null);
    setQuestion(null);
    setError("");
    setSaved(null);
    setRestored(null);
  }
  function fill(key: Setting) {
    edit(sentence(examples[key]));
    requestAnimationFrame(() => {
      field.current?.focus();
      field.current?.scrollIntoView({ block: "nearest" });
    });
  }
  async function submit(body: Action) {
    if (pending) return;
    if (body.action === "interpret") {
      const request = parseAutonomy(body.text);
      if (request) {
        setAutonomy(request);
        edit("");
        return;
      }
    }
    setPending(body.action);
    setError("");
    setQuestion(null);
    try {
      const res = await fetch("/api/brain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body.action === "interpret" ? { ...body, messages: conversation.current.slice(-6) } : body),
        signal: AbortSignal.timeout(30000),
      });
      if (res.status === 409) {
        setOffer(null);
        router.refresh();
        setError("Rule changed or preview expired. Preview it again.");
        return;
      }
      if (!res.ok) {
        const failure = await res.json().catch(() => null);
        throw Error(failure?.error || "Brain could not complete this request.");
      }
      const data: Result = await res.json();
      if (data.entry) recordBrain(data.entry);
      if (body.action === "interpret") {
        if (data.readBy) setReader({ readBy: data.readBy, model: data.model, answer: data.answer, checks: data.checks });
        conversation.current = [
          ...conversation.current,
          { role: "user" as const, content: body.text },
          { role: "assistant" as const, content: (data.answer ?? (data.kind && data.kind !== "change" ? data.en : "A rule preview is ready for human approval.")).slice(0, 1000) },
        ].slice(-6);
        if (data.state.version !== version) router.refresh();
        if (data.kind === "change") {
          setText(sentence(data.preview.change));
          setOffer(data);
        } else if (data.kind) setQuestion(data);
      } else {
        setRevision({ base: state, result: data.state });
        edit("");
        if (body.action === "undo" && applied && data.entry)
          setRestored({ at: data.state.history[0].at, preview: saved.preview });
        if (body.action === "apply" && offer && data.entry)
          setSaved({
            preview: offer.preview,
            at: data.state.history[0].at,
            id: data.entry.id,
          });
      }
    } catch (failure) {
      setError(
        failure instanceof Error && (failure.name === "TimeoutError" || failure.name === "AbortError")
          ? "Brain request timed out. Refresh to check the current rule before retrying."
          : failure instanceof Error
            ? failure.message
            : "Brain could not complete this request.",
      );
    } finally {
      setPending(null);
    }
  }
  const key = preview?.change.key;
  const count = preview?.affected.length ?? 0;
  const undo = history[0] && (
    <button
      className="p-link"
      disabled={!!pending}
      onClick={() => submit({ action: "undo", version })}
    >
      <Undo2 size={16} />
      Undo v{version}
    </button>
  );
  return (
    <main className="product b-brain" data-impact={!!preview}>
      <header className="p-between p-heading">
        <div>
          <h1 aria-live="polite">
            {preview
              ? `${count} ${count === 1 ? "case" : "cases"} ${reversed ? "restored" : applied ? "moved" : "affected"}`
              : "Company brain"}
          </h1>
          <p>
            {preview
              ? reversed
                ? "The previous rule is back in effect."
                : sentence(preview.change)
              : "Ask about your company, or tell Churro what to change."}
          </p>
        </div>
        <span className="b-authority">
          <ShieldCheck size={17} /> Director approves rule changes
        </span>
      </header>
      {!preview && (
        <div className="b-rules" role="group" aria-label="Active rules">
          <BrainCore
            state={
              pending
                ? "thinking"
                : question?.kind === "refused"
                  ? "blocked"
                  : text
                    ? "listening"
                    : "idle"
            }
          />
          {rules.map((k) => (
            <button key={k} disabled={!!pending} onClick={() => fill(k)}>
              <span>
                {label[k]} <PencilLine size={15} />
              </span>
              <strong>{value(k, s[k])}</strong>
            </button>
          ))}
        </div>
      )}
      <section
        className="b-composer"
        data-state={
          reversed ? "undo" : applied ? "applied" : preview ? "preview" : "edit"
        }
      >
        {!preview && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim() && !preview)
                submit({ action: "interpret", text });
            }}
          >
            <div className="b-sentence">
              <textarea
                ref={field}
                rows={1}
                maxLength={500}
                required
                disabled={!!pending}
                aria-label="Ask Churro"
                placeholder="Ask a question or change a rule…"
                value={text}
                onChange={(e) => edit(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
              />
            </div>
            <div className="p-between b-submit">
              {!text ? (
                <button
                  type="button"
                  className="p-link"
                  onClick={() => fill("lyonDisputes")}
                >
                  Try: {sentence(examples.lyonDisputes)}
                  <ArrowUpRight size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="p-link"
                  disabled={!!pending}
                  onClick={() => edit("")}
                >
                  <X size={15} />
                  Clear
                </button>
              )}
              <Button type="submit" disabled={!text.trim() || !!pending}>
                {pending === "interpret" ? "Thinking…" : "Send"}
                <ArrowRight size={16} />
              </Button>
            </div>
          </form>
        )}
        {question && (
          <p role="status" className="b-question">
            {question.kind === "refused" && <LockKeyhole size={17} />}
            {question.en}
          </p>
        )}
        {error && (
          <p role="alert" className="b-question">
            {error}
          </p>
        )}
        <div aria-live="polite">
          {preview && key && (
            <div className="b-impact">
              {(key !== "lyonDisputes" || !preview.affected.length) && (
                <div className="b-diff">
                  <span>{label[key]}</span>
                  <del>
                    {value(
                      key,
                      reversed ? preview.after[key] : preview.before[key],
                    )}
                  </del>
                  <ArrowRight size={18} />
                  <strong>
                    {value(
                      key,
                      reversed ? preview.before[key] : preview.after[key],
                    )}
                  </strong>
                </div>
              )}
              <BrainGate
                preview={preview}
                applied={applied}
                reversed={reversed}
                pending={!!pending}
              />
              {stale && <p role="alert">Rule changed. Please preview again.</p>}
              <div className="p-between b-actions">
                <div className="b-phase" role="status">
                  {applied || reversed ? (
                    <>
                      <Check size={18} />
                      {reversed ? "Rule restored" : "Rule applied"} · v{version}
                    </>
                  ) : (
                    "Preview only. No cases have moved."
                  )}
                </div>
                {applied || reversed ? (
                  <>
                    {applied ? (
                      <>
                        <Link href={"/journal#" + saved.id} className="p-link">
                          Audit log <ArrowUpRight size={16} />
                        </Link>
                        {undo}
                      </>
                    ) : (
                      <Link href="/journal" className="p-link">
                        Audit log
                      </Link>
                    )}
                    <Button onClick={() => edit("")}>
                      Change another rule
                      <ArrowRight size={16} />
                    </Button>
                  </>
                ) : (
                  <>
                    <button
                      className="p-link"
                      disabled={!!pending}
                      onClick={() => {
                        edit(text);
                        requestAnimationFrame(() => field.current?.focus());
                      }}
                    >
                      <PencilLine size={16} />
                      Edit
                    </button>
                    <button
                      className="p-link"
                      disabled={!!pending}
                      onClick={() => edit("")}
                    >
                      Discard
                    </button>
                    <Button
                      disabled={!!pending || !!stale}
                      onClick={() =>
                        offer && submit({ action: "apply", token: offer.token })
                      }
                    >
                      <Check size={18} />
                      Approve rule
                    </Button>
                  </>
                )}
              </div>

              <Transfers
                key={preview.version + key + reversed}
                preview={preview}
                applied={applied}
                reversed={reversed}
              />
            </div>
          )}
        </div>
      </section>
      {reader?.answer && preview && <p className="b-question">{reader.answer}</p>}
      {reader && (
        <p className="b-source" role="status">
          {reader.readBy === "ai" ? `Churro · ${reader.model ?? "AI"}${reader.checks?.length ? ` · ${reader.checks.length} checks` : ""}` : "Typed rule check · no model used"}
        </p>
      )}
      <Autonomy request={autonomy} />
      <div className="p-between b-head">
        <h2>
          Active rules <span>v{version}</span>
        </h2>
        {!preview && undo}
      </div>
      {coverage && (
        <Link href="/case/M033418" id="coverage" className="p-link">
          Decision for this job sheet only · {coverage.summary}
          <ArrowUpRight size={15} />
        </Link>
      )}
      <p className="b-source">Starting values are example settings.</p>
      <p className="b-locked">
        <LockKeyhole size={16} />
        Contracts, warranties and legal duties are locked. A source document is
        required.
      </p>
      <details className="b-history">
        <summary className="p-link">
          <ShieldCheck size={16} />
          Agent permissions
          <ChevronDown size={15} />
        </summary>
        <div>
          <p>
            <strong>Can read:</strong> {AGENTS.brain.mayReadEn}
          </p>
          <p>
            <strong>Can draft:</strong> {AGENTS.brain.mayDraftEn}
          </p>
          <p>
            <strong>Never allowed:</strong> {AGENTS.brain.canNeverEn}
          </p>
        </div>
      </details>
      {history.length > 0 && (
        <details className="b-history">
          <summary className="p-link">
            <History size={16} />
            Version history
            <ChevronDown size={15} />
          </summary>
          {history.map((r) => (
            <div key={r.version}>
              <strong>
                v{r.version} · {r.undone && "Undo · "}
                {label[r.change.key]}
              </strong>{" "}
              · {value(r.previous.key, r.previous.value)} →{" "}
              {value(r.change.key, r.change.value)}
              <small>
                {owner(r.owner)} · {r.source} · {date(r.at, true)} ·{" "}
                {time(r.at)}
              </small>
            </div>
          ))}
        </details>
      )}
    </main>
  );
}
