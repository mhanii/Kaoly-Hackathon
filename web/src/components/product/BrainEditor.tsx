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
  Undo2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui";
import Horse from "@/components/brand/Horse";
import { recordBrain, useSession } from "@/lib/store";
import type { AuditEntry } from "@/lib/types";
import type { Brain, Setting, Preview, Guidance } from "@/lib/brain";
import { Agent, useProduct, useRuleRefresh } from "./common";
import Autonomy, { parseAutonomy, type Request } from "./Autonomy";
import "./brain.css";

type Offer = { kind: "change"; token: string; preview: Preview };
type Action =
  | { action: "interpret"; text: string }
  | { action: "apply"; token: string }
  | { action: "undo"; version: number };
type Result = { state: Brain; entry?: AuditEntry } & (
  Offer | Guidance | { kind?: undefined }
);
const rules: Setting[] = [
  "approvalLimit",
  "lyonDisputes",
  "reminderDays",
  "renewalDays",
];

function useLabels() {
  const { t, eur } = useProduct();
  const label = {
    approvalLimit: t("Validation DAF", "CFO review"),
    lyonDisputes: t("Litiges de Lyon", "Lyon disputes"),
    reminderDays: t("Première relance", "First reminder"),
    renewalDays: t("Renouvellement", "Renewal review"),
  };
  function value(key: Setting, v: string | number) {
    const days = v + t(" j", v === 1 ? " day" : " days");
    switch (key) {
      case "approvalLimit":
        return t("Au-dessus de ", "Above ") + eur(Number(v));
      case "reminderDays":
        return days + t(" de retard", " overdue");
      case "renewalDays":
        return days + t(" avant la fin", " before expiry");
      case "lyonDisputes":
        return t("Comptabilité " + v, v + " accounting");
    }
  }
  return { label, value };
}
function Transfers({
  preview,
  applied,
}: {
  preview: Preview;
  applied: boolean;
}) {
  const { t, owner, eur, date } = useProduct();
  const { label, value } = useLabels();
  const changesOwner = preview.change.key === "lyonDisputes";
  const [expanded, setExpanded] = useState<string | null>(null);
  const routes = new Map<string, Preview["affected"]>();
  for (const row of preview.affected) {
    const key = row.from + ">" + row.to;
    if (!routes.has(key)) routes.set(key, []);
    routes.get(key)!.push(row);
  }
  if (!routes.size)
    return (
      <p className="p-empty">
        {t("Aucun dossier ne change de file.", "No cases change queues.")}
      </p>
    );
  return (
    <div className="b-routes">
      {[...routes].map(([key, rows]) => {
        const { from, to } = rows[0];
        const n = rows.length;
        const cols = Math.min(42, Math.ceil(Math.sqrt(n * 4)));
        const height = Math.ceil(n / cols);
        const visible = routes.size === 1 ? 2 : 1;
        const open = expanded === key;
        const listId =
          "cases-" +
          from?.replaceAll(" ", "-") +
          "-" +
          to?.replaceAll(" ", "-");
        return (
          <div key={key} className="b-route">
            <span className="b-flow">
              {changesOwner ? (
                <del>{value("lyonDisputes", preview.before.lyonDisputes)}</del>
              ) : (
                <strong>{owner(from)}</strong>
              )}
              <svg viewBox="0 0 300 90" aria-hidden="true">
                <path
                  d="M0 45H290M280 35l10 10-10 10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                {rows.map((row, i) => {
                  const step = Math.min(22, 82 / height, 192 / cols);
                  const x = 128 + ((i % cols) - cols / 2) * step;
                  const y = 45 + (Math.floor(i / cols) - height / 2) * step;
                  return (
                    <rect
                      key={row.id}
                      width={step * 0.78}
                      height={step * 0.78}
                      x={x}
                      y={y}
                      style={{
                        animationDelay:
                          Math.round(
                            (340 * (i % cols)) / cols + (80 * (i % 3)) / 3,
                          ) + "ms",
                      }}
                    />
                  );
                })}
              </svg>
              <strong>
                {changesOwner
                  ? value("lyonDisputes", preview.after.lyonDisputes)
                  : owner(to)}
              </strong>
            </span>
            <div className="b-label">
              <span className="b-count">
                {changesOwner && label.lyonDisputes + " · "}
                {n} {n === 1 ? t("dossier", "case") : t("dossiers", "cases")}
              </span>
              {n > visible && (
                <button
                  className="p-link"
                  aria-expanded={open}
                  aria-controls={listId}
                  onClick={() => setExpanded(open ? null : key)}
                >
                  {open
                    ? t("Réduire", "Show less")
                    : t("Tout voir", "View all")}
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
  const { t, lang, date, time, owner, router } = useProduct();
  const { label, value } = useLabels();
  const [autonomy, setAutonomy] = useState<Request>();
  const [text, setText] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [question, setQuestion] = useState<Guidance | null>(null);
  const [pending, setPending] = useState<Action["action"] | null>(null);
  const [error, setError] = useState("");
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
  const preview = applied ? saved.preview : offer?.preview;
  const stale = offer && offer.preview.version !== version;
  const city = s.lyonDisputes === "Paris" ? "Lyon" : "Paris";
  const limit = s.approvalLimit === 4000 ? 3000 : 4000;
  const examples = {
    lyonDisputes: t(
      "Confier les litiges de Lyon à la comptabilité de " + city + ".",
      "Send Lyon disputes to " + city + " accounting.",
    ),
    approvalLimit: t(
      "Les factures de plus de " + limit + " euros passent au DAF.",
      "Invoices above €" + limit + " go to the CFO.",
    ),
    reminderDays: t(
      "Relancer après " + (s.reminderDays === 30 ? 7 : 30) + " jours.",
      "Review reminders after " + (s.reminderDays === 30 ? 7 : 30) + " days.",
    ),
    renewalDays: t(
      "Prévoir les renouvellements " +
        (s.renewalDays === 90 ? 60 : 90) +
        " jours avant la fin.",
      "Review renewals " +
        (s.renewalDays === 90 ? 60 : 90) +
        " days before expiry.",
    ),
  };
  function edit(input: string) {
    setText(input);
    setOffer(null);
    setQuestion(null);
    setError("");
    setSaved(null);
  }
  function fill(key: Setting) {
    edit(examples[key]);
    field.current?.focus();
    field.current?.scrollIntoView({ block: "nearest" });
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
        body: JSON.stringify(body),
      });
      if (res.status === 409) {
        setOffer(null);
        router.refresh();
        setError(
          t(
            "Version modifiée ou aperçu expiré. Relancez l’aperçu.",
            "Rule changed or preview expired. Preview it again.",
          ),
        );
        return;
      }
      if (!res.ok) throw Error();
      const data: Result = await res.json();
      if (data.entry) recordBrain(data.entry);
      if (body.action === "interpret") {
        if (data.state.version !== version) router.refresh();
        if (data.kind === "change") setOffer(data);
        else if (data.kind) setQuestion(data);
      } else {
        setRevision({ base: state, result: data.state });
        edit("");
        if (body.action === "apply" && offer && data.entry)
          setSaved({
            preview: offer.preview,
            at: data.state.history[0].at,
            id: data.entry.id,
          });
      }
    } catch {
      setError(
        t(
          "Vérifiez la connexion puis réessayez.",
          "Check your connection and try again.",
        ),
      );
    } finally {
      setPending(null);
    }
  }
  const key = preview?.change.key;
  const undo = history[0] && (
    <button
      className="p-link"
      disabled={!!pending}
      onClick={() => submit({ action: "undo", version })}
    >
      <Undo2 size={16} />
      {t("Annuler", "Undo")} v{version}
    </button>
  );
  return (
    <main className="product b-brain">
      <header className="p-between p-heading">
        <h1>{t("Cerveau de l’entreprise", "Company brain")}</h1>
        <Agent id="brain" />
      </header>
      <section
        className="fil-card b-composer"
        data-state={applied ? "applied" : preview ? "preview" : "edit"}
      >
        {!applied && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (text.trim() && !preview)
                submit({ action: "interpret", text });
            }}
          >
            <div className="b-sentence">
              <Horse
                state={
                  pending
                    ? "thinking"
                    : question?.kind === "refused"
                      ? "blocked"
                      : offer
                        ? "found"
                        : text
                          ? "listening"
                          : "idle"
                }
                size={80}
              />
              <textarea
                ref={field}
                rows={2}
                maxLength={500}
                required
                disabled={!!pending}
                aria-label={t("Modifier une règle", "Change a rule")}
                placeholder={t(
                  "Quelle règle souhaitez-vous modifier ?",
                  "What rule would you change?",
                )}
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
            {!preview && (
              <div className="p-between b-submit">
                {!text ? (
                  <button
                    type="button"
                    className="p-link"
                    onClick={() => fill("lyonDisputes")}
                  >
                    {t("Essayer : ", "Try: ")}
                    {examples.lyonDisputes}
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
                    {t("Effacer", "Clear")}
                  </button>
                )}
                <Button type="submit" disabled={!text.trim() || !!pending}>
                  {pending === "interpret"
                    ? t("Vérification…", "Checking…")
                    : t("Voir l’impact", "Preview impact")}
                  <ArrowRight size={16} />
                </Button>
              </div>
            )}
          </form>
        )}
        {applied && (
          <div className="p-row b-success">
            <Horse state="approved" size={66} />
            <h2>
              {t("Règle appliquée", "Rule applied")} · v{version}
            </h2>
            <Link href={"/journal#" + saved.id} className="p-link">
              {t("Journal", "Audit log")}
              <ArrowUpRight size={16} />
            </Link>
          </div>
        )}
        {question && (
          <p role="status" className="b-question">
            {question.kind === "refused" && <LockKeyhole size={17} />}
            {question[lang]}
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
                  <del>{value(key, preview.before[key])}</del>
                  <ArrowRight size={18} />
                  <strong>{value(key, preview.after[key])}</strong>
                </div>
              )}
              <Transfers
                key={preview.version + key}
                preview={preview}
                applied={applied}
              />
              {stale && (
                <p role="alert">
                  {t(
                    "La règle a changé. Recommencez.",
                    "Rule changed. Please preview again.",
                  )}
                </p>
              )}
              <div className="p-between b-actions">
                {applied ? (
                  <>
                    {undo}
                    <Button onClick={() => edit("")}>
                      {t("Autre règle", "Change another rule")}
                      <ArrowRight size={16} />
                    </Button>
                  </>
                ) : (
                  <>
                    <button
                      className="p-link"
                      disabled={!!pending}
                      onClick={() => edit("")}
                    >
                      {t("Abandonner", "Discard")}
                    </button>
                    <Button
                      disabled={!!pending || !!stale}
                      onClick={() =>
                        offer && submit({ action: "apply", token: offer.token })
                      }
                    >
                      <Check size={18} />
                      {t("Approuver la règle", "Approve rule")}
                    </Button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
      <Autonomy request={autonomy} />
      <div className="p-between b-head">
        <h2>
          {t("Règles actives", "Active rules")} <span>v{version}</span>
        </h2>
        {!applied && !preview && undo}
      </div>
      <div className="b-rules">
        {rules.map((k) => (
          <button key={k} disabled={!!pending} onClick={() => fill(k)}>
            <strong>{label[k]}</strong>
            <span>{value(k, s[k])}</span>
            <PencilLine size={16} />
          </button>
        ))}
      </div>
      {coverage && (
        <Link href="/case/M033418" id="coverage" className="p-link">
          {t(
            "Décision sur ce bon uniquement",
            "Decision for this job sheet only",
          )}{" "}
          · {coverage.summary}
          <ArrowUpRight size={15} />
        </Link>
      )}
      <p className="b-source">
        {t(
          "Valeurs initiales : exemples.",
          "Starting values are example settings.",
        )}
      </p>
      <p className="b-locked">
        <LockKeyhole size={16} />
        {t(
          "Contrats, garanties et obligations légales : justificatif requis.",
          "Contracts, warranties and legal duties are locked. A source document is required.",
        )}
      </p>
      {history.length > 0 && (
        <details className="b-history">
          <summary className="p-link">
            <History size={16} />
            {t("Historique des versions", "Version history")}
            <ChevronDown size={15} />
          </summary>
          {history.map((r) => (
            <div key={r.version}>
              <strong>
                v{r.version} · {r.undone && t("Annulation · ", "Undo · ")}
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
