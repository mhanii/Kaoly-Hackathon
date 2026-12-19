"use client";
import { useState } from "react";
import Link from "next/link";
import {
  Phone,
  Wrench,
  Package,
  RotateCcw,
  FileText,
  Receipt,
  Wallet,
  CalendarDays,
  Mic,
  Check,
  X,
  ArrowLeft,
  Scale,
  ArrowRight,
  ChevronRight,
  ClipboardCheck,
} from "lucide-react";
import type { Thread, Proposal, Evidence, AuditEntry } from "@/lib/types";
import { useLang, Button, Badge, Card } from "@/components/ui";
import { useSession } from "@/lib/store";
import "./desk.css";
import { proposalTitle, ruleText, eventTitle } from "./labels";
const icons = {
  call: Phone,
  visit: Wrench,
  part: Package,
  return: RotateCcw,
  quote: FileText,
  invoice: Receipt,
  payment: Wallet,
  planned: CalendarDays,
  note: Mic,
  decision: ClipboardCheck,
};
function money(n: number, lang: string) {
  return new Intl.NumberFormat(lang, {
    style: "currency",
    currency: "EUR",
  }).format(n);
}
function Sources({ rows }: { rows: Evidence[] }) {
  const { t } = useLang();
  return rows.length ? (
    <div className="sources">
      <h4 className="micro">{t("Lignes sources", "Source rows")}</h4>
      {rows.map((r, i) => (
        <details key={i}>
          <summary>
            <ChevronRight size={15} />
            <code>{r.rowId}</code>
            <span>{r.file}</span>
          </summary>
          <p>
            {r.date} {r.quote}
          </p>
        </details>
      ))}
    </div>
  ) : null;
}
function Review({ p, entry }: { p: Proposal; entry?: AuditEntry }) {
  const { lang, t } = useLang(),
    { decide } = useSession();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function choose(action: "approve" | "reject") {
    setBusy(true);
    setError("");
    try {
      const result = await decide(p, action, "Exploitation");
      if (result.action.endsWith("_blocked")) setError(result.summary);
    } catch {
      setError(
        t(
          "Décision non enregistrée. Réessayez.",
          "Decision failed. Try again.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  const ok = entry?.action === "approved";
  if (entry)
    return (
      <Card className="review result">
        <div className="dline">
          <Badge tone={ok ? "success" : "info"}>
            {ok ? t("Approuvé", "Approved") : t("Refusé", "Rejected")}
          </Badge>
          <Link className="back" href="/journal">
            {t("Voir le journal", "See activity")} <ArrowRight size={16} />
          </Link>
        </div>
        <h4>{proposalTitle(p, lang)}</h4>
        <small>
          {entry.actor} · {new Date(entry.at).toLocaleString(lang)}
        </small>
        {ok && p.kind === "cancel_visit" && (
          <p>
            {t(
              "Retour retiré du planning.",
              "Return visit removed from the schedule.",
            )}
          </p>
        )}
        {ok && p.message && (
          <>
            <p>{t("Message prêt à envoyer", "Message ready to send")}</p>
            <blockquote>{p.message}</blockquote>
          </>
        )}
        <details>
          <summary>
            <ChevronRight size={16} />
            {t("Règle et justificatifs", "Rule and evidence")}
          </summary>
          <p>{ruleText(p, lang)}</p>
          <Sources rows={p.evidence} />
        </details>
      </Card>
    );
  return (
    <Card className="review">
      <div className="dline">
        {p.kind === "block_invoice" ? (
          <Badge tone="block">{t("Facture bloquée", "Invoice blocked")}</Badge>
        ) : (
          <Badge tone={p.needsApproval ? "warn" : "info"}>
            {p.needsApproval
              ? t("À valider", "Review required")
              : t("Suggestion", "Suggestion")}
          </Badge>
        )}
        <small>
          {p.owner.role} · {p.owner.name}
        </small>
      </div>
      <h3>{proposalTitle(p, lang)}</h3>
      <p lang="fr">{p.why}</p>
      {p.lines?.map((l, i) => (
        <div className="cost" key={i}>
          <div>
            {l.qty} × {l.label}
            {l.coveredBy && <small>{l.coveredBy}</small>}
          </div>
          <code>{money(l.totalHt, lang)}</code>
        </div>
      ))}
      {p.amountHt != null && (
        <div className="cost">
          <strong>{t("Total HT", "Total excl. VAT")}</strong>
          <code>{money(p.amountHt, lang)}</code>
        </div>
      )}
      {p.message && <blockquote>{p.message}</blockquote>}
      <div className="rule">
        <Scale size={18} />
        <div>
          <h4>{t("Règle appliquée", "Applied rule")}</h4>
          <p>{ruleText(p, lang)}</p>
        </div>
      </div>
      <Sources rows={p.evidence} />
      <div aria-live="polite">
        <div className="buttons">
          <Button disabled={busy} onClick={() => choose("approve")}>
            <Check size={18} />
            {t("Approuver", "Approve")}
          </Button>
          <Button
            disabled={busy}
            variant="secondary"
            onClick={() => choose("reject")}
          >
            <X size={18} />
            {t("Refuser", "Reject")}
          </Button>
        </div>
        {error && <p role="alert">{error}</p>}
      </div>
    </Card>
  );
}
export default function Dossier({
  thread,
  initial,
}: {
  thread: Thread;
  initial: Proposal[];
}) {
  const { lang, t } = useLang(),
    { journal, events, proposals, removedJobs, notes } = useSession();
  const { job, id } = thread;
  const items = [...thread.events, ...(events[id] ?? [])];
  const priority = (p: Proposal) =>
    p.kind === "draft_quote" ? 2 : p.kind === "block_invoice" ? 1 : 0;
  const live = [...(proposals[id] ?? [])].sort(
    (a, b) => priority(b) - priority(a),
  );
  const choices = [
    ...new Map([...live, ...initial].map((p) => [p.id, p])).values(),
  ];
  const decisions = journal.filter(
    (e) =>
      e.threadId === id && (e.action === "approved" || e.action === "rejected"),
  );
  return (
    <main className="desk dossier">
      <Link href="/" className="back">
        <ArrowLeft size={17} />
        {t("Planning", "Schedule")}
      </Link>
      <h1>{job.client.name}</h1>
      <div className="meta">
        {[
          job.client.city,
          job.equipment?.label,
          job.technician.name,
          job.agency,
          job.contract?.plan,
        ]
          .filter(Boolean)
          .join("  ·  ")}
        <code>{id}</code>
      </div>
      <div className="thread-links">
        <a href="#timeline">
          {t("Voir le fil", "Timeline")} ({items.length})
        </a>
        <a href="#actions">
          {t("Actions", "Actions")} ({choices.length})
        </a>
      </div>
      <div className="split">
        <section id="timeline">
          <h2>{t("Fil de l’intervention", "Job timeline")}</h2>
          <ol>
            {items.map((e) => {
              const Icon = icons[e.kind];
              const iso = e.at.replace(" ", "T");
              const date = Number.isNaN(Date.parse(iso))
                ? e.at
                : new Date(iso).toLocaleDateString(lang, {
                    day: "numeric",
                    month: "short",
                  });
              const clock = iso.endsWith("Z")
                ? new Date(iso).toLocaleTimeString(lang, {
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : e.at.match(/[T ](\d\d:\d\d)/)?.[1];
              const cancelled =
                e.kind === "planned" && removedJobs.includes(id);
              return (
                <li key={e.id} className={"event " + e.kind}>
                  <div className="node">
                    <Icon size={18} />
                  </div>
                  <details
                    open={
                      e.kind === "note" || (e.kind === "decision" && !!e.detail)
                    }
                  >
                    <summary>
                      <span>
                        <span className="micro">
                          {date} {clock && " · " + clock}{" "}
                          {e.actor && " · " + e.actor}
                        </span>
                        <strong className={cancelled ? "line-through" : ""}>
                          {eventTitle(e, lang)}
                        </strong>
                        {e.amountHt != null && e.kind !== "part" && (
                          <code>
                            {money(e.amountHt, lang)} {t("HT", "excl. VAT")}
                          </code>
                        )}
                        {cancelled && (
                          <Badge>{t("Annulée", "Cancelled")}</Badge>
                        )}
                      </span>
                      <ChevronRight size={16} />
                    </summary>
                    {lang === "en" && <p lang="fr">{e.title}</p>}
                    {e.detail && <p>{e.detail}</p>}
                    {e.evidence && (
                      <div className="event-source">
                        <code>{e.evidence.rowId}</code> · {e.evidence.file}
                        {e.evidence.quote !== e.detail && (
                          <p>{e.evidence.quote}</p>
                        )}
                      </div>
                    )}
                    {!e.detail && !e.evidence && (
                      <p>{new Date(iso).toLocaleString(lang)}</p>
                    )}
                  </details>
                </li>
              );
            })}
          </ol>
        </section>
        <section aria-live="polite">
          <h2 id="actions">{t("Actions proposées", "Proposed actions")}</h2>
          {notes[id] && (
            <Card className="recent">
              <Mic size={18} />
              <div>
                <h4>{t("Dernière note", "Latest note")}</h4>
                <p>{notes[id].transcript}</p>
                <small>
                  {notes[id].readBy === "ai"
                    ? t("Lue par l’IA", "Read by AI")
                    : t(
                        "Lecture par règles, IA indisponible",
                        "Read by rules, AI unavailable",
                      )}
                </small>
                {notes[id].facts.missing.map((q, i) => (
                  <strong key={i}>{q}</strong>
                ))}
              </div>
            </Card>
          )}
          {choices.map((p) => (
            <Review
              key={p.id}
              p={p}
              entry={decisions.find((e) => e.proposalId === p.id)}
            />
          ))}
          {!choices.length && !job.checks.length && (
            <Card className="review">
              <p>
                {t(
                  "Aucune action proposée pour le moment.",
                  "No proposed actions yet.",
                )}
              </p>
            </Card>
          )}
          {job.checks
            .filter((c) => !initial.some((p) => p.why === c.detail))
            .map((c) => (
              <Card className="review" key={c.kind}>
                <Badge tone={c.severity}>{t("Contrôle", "Check")}</Badge>
                <h3>{c.title}</h3>
                <p>{c.detail}</p>
                <Sources rows={c.evidence} />
              </Card>
            ))}
        </section>
      </div>
    </main>
  );
}
