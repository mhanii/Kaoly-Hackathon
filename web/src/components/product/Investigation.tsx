"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  Mail,
  CalendarDays,
  ShieldCheck,
  RotateCcw,
  ScanLine,
  Square,
  LockKeyhole,
  X,
  ChevronRight,
  Files,
} from "lucide-react";
import { Button } from "@/components/ui";
import Horse from "@/components/brand/Horse";
import { QrCode } from "@/components/channel/QrCode";
import { useActor } from "@/lib/access/useActor";
import { roleToTitle } from "@/lib/access/policy";
import { canUseTool } from "@/lib/access/titles";
import { ActorPicker, Tools } from "./ActorPicker";
import { recordBrain } from "@/lib/store";
import { useHostRoom } from "@/lib/channel/useHostRoom";
import {
  isRefundQuestion,
  refundChoices,
  refundPrompt,
} from "@/lib/refund-question";
import type {
  InvestigateCaseSummary,
  InvestigateRequest,
  InvestigateResultEvent,
  InvestigateStepEvent,
  PlanJob,
} from "@/lib/types";
import { useProduct, normalize, Filter } from "./common";
import { equipment } from "./language";
import { Scramble, maskParts } from "./Scramble";
import { Trace, SourceRow, Steps } from "./Trace";
import { Fixes } from "./Fixes";
import { readInvestigation } from "./stream";
import { prepareDocument } from "./prepare";
import mail from "@/brevane/dispute.json";
import "./BrainQueue.css";
import "./investigation.css";

type Directory = {
  cases: InvestigateCaseSummary[];
  mode: "ai" | "checklist";
  modeLabel: string;
};
type Phase = "idle" | "preparing" | "masking" | "running" | "done" | "error";
type Prepared = Awaited<ReturnType<typeof prepareDocument>>;
type ModelInput = { seen: string; masked: number };

function Conclusion({
  result,
  steps,
}: {
  result: InvestigateResultEvent;
  steps: InvestigateStepEvent[];
}) {
  // Keep decimals and VAT labels intact. The complete finding stays with the proof.
  const headline = result.headline.trim() || result.story.trim();
  const [first, ...rest] = headline.split(
    /(?<=[.!?])(?<!\b(?:excl|incl|approx|no)\.)\s+(?=[A-Z0-9“€])|\n+/,
  );
  const story = result.story.trim();
  const rows = steps.flatMap((step) => step.rows);
  return (
    <>
      <h2>{first}</h2>
      {(rest.length > 0 ||
        (story && story !== headline) ||
        result.claims.length > 0) && (
        <details>
          <summary>
            <ChevronDown size={16} />
            Show proof
          </summary>
          {rest.length > 0 && <p>{rest.join(" ")}</p>}
          {story && story !== headline && <p>{story}</p>}
          {result.claims.map((claim) => (
            <div key={claim.id}>
              <strong>{claim.text}</strong>
              {claim.rowIds.map((rowId) => {
                const row = rows.find((r) => r.rowId === rowId);
                return row ? (
                  <SourceRow key={rowId} row={row} />
                ) : (
                  <code key={rowId}>{rowId}</code>
                );
              })}
            </div>
          ))}
        </details>
      )}
    </>
  );
}

function ModelView({ inputs }: { inputs: ModelInput[] }) {
  const { t } = useProduct();
  const ref = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  if (!inputs.length) return null;
  return (
    <>
      <button
        className="p-link"
        role="switch"
        aria-checked={open}
        onClick={() => {
          setOpen(true);
          ref.current?.showModal();
        }}
      >
        {t("Ce que l’IA a vu", "What the AI saw")}
        <span className="i-switch" />
      </button>
      <dialog
        className="p-dialog i-model"
        ref={ref}
        onClose={() => setOpen(false)}
      >
        <div>
          <div className="p-between">
            <h2>{t("Ce que l’IA a vu", "What the AI saw")}</h2>
            <button
              className="p-icon"
              aria-label={t("Fermer", "Close")}
              onClick={() => ref.current?.close()}
            >
              <X />
            </button>
          </div>
          <p>
            {t(
              "Messages masqués envoyés au modèle. Un nom dans du texte libre peut échapper au filtre.",
              "Masked messages sent to the model. Names in free text can slip through the filter.",
            )}
          </p>
          {inputs.map(({ seen, masked }, i) => (
            <details key={i} open={i === 0}>
              <summary>
                <ChevronDown size={16} />
                {t("Appel", "Call")} {i + 1} · {masked}{" "}
                {t("éléments masqués", "masked")}
              </summary>
              <pre>
                {seen
                  .split(
                    /(\b(?:CLIENT|PERSON|EMAIL|PHONE|ADDRESS|IBAN|SIRET)_\d+\b)/g,
                  )
                  .map((s, k) => (k % 2 ? <mark key={k}>{s}</mark> : s))}
              </pre>
            </details>
          ))}
        </div>
      </dialog>
    </>
  );
}

function CasePicker({ cases }: { cases: InvestigateCaseSummary[] }) {
  const { t } = useProduct();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(30);
  const dialog = useRef<HTMLDialogElement>(null);
  const match = normalize(query);
  const options = cases.filter((c) =>
    normalize([c.clientName, c.id, c.title, c.invoiceId].join(" ")).includes(
      match,
    ),
  );
  return (
    <>
      <button className="p-link" onClick={() => dialog.current?.showModal()}>
        <Files size={16} />
        {t("Changer de dossier", "Switch case")}
        <ChevronDown size={15} />
      </button>
      <dialog
        className="p-dialog i-picker"
        ref={dialog}
        aria-label={t("Dossiers", "Cases")}
      >
        <div>
          <div className="p-between">
            <Filter
              label={t("Client ou référence", "Customer or reference")}
              value={query}
              set={setQuery}
            />
            <button
              className="p-icon"
              onClick={() => dialog.current?.close()}
              aria-label={t("Fermer", "Close")}
            >
              <X />
            </button>
          </div>
          <small>
            {options.length} {t("dossiers", "cases")} ·{" "}
            {options.filter((c) => c.category === "email_dispute").length}{" "}
            {t("courriels", "emails")}
          </small>
          {options.slice(0, limit).map((c) => (
            <Link
              href={`/case/${encodeURIComponent(c.id)}?investigate=1`}
              prefetch={false}
              key={c.id}
              onClick={() => dialog.current?.close()}
            >
              <span>
                <strong>{c.clientName}</strong>
                <small>
                  {c.title} · {c.id}
                </small>
              </span>
              <ChevronRight size={15} />
            </Link>
          ))}
          {options.length > limit && (
            <button className="p-link" onClick={() => setLimit((n) => n + 50)}>
              {t("Voir plus", "Show more")}
            </button>
          )}
          {!options.length && (
            <p className="p-empty">{t("Aucun dossier.", "No matches.")}</p>
          )}
        </div>
      </dialog>
    </>
  );
}

function Phone({ host }: { host: ReturnType<typeof useHostRoom> }) {
  const { t } = useProduct();
  const { room, messages, status, create, error } = host;
  const feed = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [messages.length]);
  return (
    <aside className="i-phone">
      <div className="p-row">
        <ScanLine size={19} />
        <strong>{t("Jouez le client", "Be the customer")}</strong>
      </div>
      {error || status === "expired" ? (
        <button className="p-link" onClick={create}>
          {t("Rouvrir la conversation", "Reconnect to chat")}
        </button>
      ) : !room ? (
        <small>{t("Connexion…", "Connecting…")}</small>
      ) : (
        <>
          {!messages.length && (
            <a
              className="i-qr"
              target="_blank"
              rel="noopener noreferrer"
              href={room.url}
            >
              <QrCode value={room.url} size={172} />
              <span>
                {t(
                  "Scannez pour écrire à la comptabilité.",
                  "Scan to message accounting.",
                )}
              </span>
            </a>
          )}
          {messages.length > 0 && (
            <>
              <div ref={feed} className="i-feed" role="log">
                {messages.map((m) => (
                  <p key={m.seq} data-sender={m.from}>
                    {m.text}
                    {m.invoice && (
                      <a
                        className="p-link"
                        href={"/api/invoices/" + m.invoice}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {t("Document joint · PDF", "Attachment · PDF")}
                      </a>
                    )}
                  </p>
                ))}
              </div>
              <details>
                <summary>{t("Afficher le QR code", "Show QR code")}</summary>
                <a target="_blank" rel="noopener noreferrer" href={room.url}>
                  <QrCode value={room.url} size={172} />
                </a>
              </details>
            </>
          )}
          <small role="status" data-live={status === "live"}>
            {status === "live"
              ? t("En direct", "Live")
              : t("Connexion…", "Connecting…")}
          </small>
        </>
      )}
    </aside>
  );
}

type Props = {
  id: string;
  customer?: string;
  job?: PlanJob;
  email?: { subject: string; body: string };
};
export default function Investigation({ id, customer, job, email }: Props) {
  const { t, lang, date } = useProduct();
  const { actor, switchActor, loading, error: actorError, can } = useActor();
  const [switching, setSwitching] = useState(false);
  const role = roleToTitle(actor.role);
  const lead = id === mail.id || id === mail.invoices[0].id;
  const [directory, setDirectory] = useState<Directory>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [phase, setPhase] = useState<Phase>("idle");
  const [mask, setMask] = useState<Prepared>();
  const [showMask, setShowMask] = useState(false);
  const [result, setResult] = useState<
    InvestigateResultEvent & { inputs?: ModelInput[] }
  >();
  const [steps, setSteps] = useState<InvestigateStepEvent[]>([]);
  const [mode, setMode] = useState<string>();
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const controller = useRef<AbortController | null>(null);
  const host = useHostRoom(undefined, lead);
  const received = host.messages.filter((m) => m.from === "customer").at(-1);
  const current = directory?.cases.find((c) => c.id === id);
  const sender = customer ?? current?.clientName ?? "";
  const subject = lead ? mail.subject : (email?.subject ?? "");
  const [locked, setLocked] = useState<string>();
  const incoming = lead ? (received?.text ?? mail.body) : email?.body;
  const source =
    locked ??
    incoming ??
    (job
      ? t(job.equipment?.label ?? "", equipment(job.equipment?.label ?? "")) +
        " · " +
        job.slot
      : (current?.title ?? ""));
  const busy =
    phase === "preparing" || phase === "masking" || phase === "running";
  const question = result?.question;
  const refund = isRefundQuestion(id, question, steps);
  const choices = refund
    ? refundChoices
    : question?.options?.map((option) => ({ label: option, answer: option }));
  useEffect(() => {
    if (loading) return;
    const abort = new AbortController();
    fetch("/api/investigate?directory=1", {
      signal: abort.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data: Directory = await r.json();
        if (!Array.isArray(data.cases)) throw Error();
        if (!abort.signal.aborted) setDirectory(data);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => {
      abort.abort();
      controller.current?.abort();
    };
  }, [retry, loading]);

  async function investigate(humanAnswer?: InvestigateRequest["humanAnswer"]) {
    controller.current?.abort();
    const ctrl = new AbortController();
    controller.current = ctrl;
    const timeout = window.setTimeout(() => ctrl.abort("deadline"), 55000);
    setPhase("running");
    setSteps([]);
    setMode(undefined);
    setError("");
    setResult(undefined);
    try {
      const payload: InvestigateRequest = {
        caseId: id,
        lang,
        humanAnswer,
        ...(lead && source !== mail.body && mask
          ? { message: mask.body.text }
          : {}),
      };
      const res = await fetch("/api/investigate?product=1", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      if (res.status === 403) {
        const denied = await res.json();
        setError(denied.error ?? "Your role cannot investigate this case.");
        setPhase("error");
        return;
      }
      if (res.status === 429) {
        setError(
          t(
            "Quota atteint. Réessayez plus tard.",
            "Investigation limit reached. Please try later.",
          ),
        );
        setPhase("error");
        return;
      }
      // Parallel tool calls can land in a single network chunk. Give each
      // returned step a frame of its own; don't delay already-spaced events.
      const animate =
        !humanAnswer && !matchMedia("(prefers-reduced-motion: reduce)").matches;
      let nextFrame = 0;
      await readInvestigation(res, async (e) => {
        if (animate && (e.event === "step" || e.event === "result")) {
          const delay = nextFrame - performance.now();
          if (delay > 0 && !ctrl.signal.aborted)
            await new Promise((resolve) => window.setTimeout(resolve, delay));
          nextFrame = performance.now() + 420;
        }
        if (ctrl.signal.aborted) return;
        if (e.event === "error") throw Error();
        if (e.event === "start") setMode(e.data.modeLabel);
        if (e.event === "step") setSteps((s) => [...s, e.data]);
        if (e.event === "result") {
          if (e.data.caseId !== id) throw Error();
          if (
            humanAnswer &&
            lead &&
            (e.data.question?.answered ||
              (e.data.mode === "ai" && e.data.status === "complete"))
          ) {
            recordBrain({
              id: "B-coverage-" + Date.now().toString(36),
              threadId: "brain",
              at: new Date().toISOString(),
              actor: actor.name,
              action: "approved",
              ruleId: "B-coverage",
              summary: e.data.question?.answered
                ? "LY25-4997 · " + e.data.question.answered
                : "M033418 · " + humanAnswer.answer,
            });
          }
          setResult(e.data);
          setMode(e.data.modeLabel);
          setPhase("done");
          setAnswer("");
        }
      });
    } catch {
      if (ctrl.signal.aborted && ctrl.signal.reason !== "deadline") return;
      setError(
        t(
          "Enquête interrompue. Aucun changement appliqué.",
          "Investigation interrupted. Nothing changed.",
        ),
      );
      setPhase("error");
    } finally {
      window.clearTimeout(timeout);
    }
  }
  async function begin() {
    if (busy) return;
    setError("");
    const documentSource = incoming ?? source;
    setLocked(documentSource);
    setPhase("preparing");
    setMask(undefined);
    setShowMask(false);
    setSteps([]);
    setResult(undefined);
    setMode(undefined);
    try {
      const prepared = await prepareDocument(sender, documentSource, subject);
      setMask(prepared);
      setPhase("masking");
    } catch {
      setPhase("error");
      setError(
        t(
          "Masquage indisponible. Enquête bloquée.",
          "Masking unavailable. Investigation blocked.",
        ),
      );
    }
  }
  function stop() {
    controller.current?.abort();
    setPhase("idle");
    setLocked(undefined);
    setMask(undefined);
    setShowMask(false);
    setSteps([]);
    setMode(undefined);
  }
  const privacy = mask && phase === "masking";
  function startMasked() {
    setShowMask(true);
    void investigate();
  }
  useEffect(() => {
    if (!result && phase !== "running") return;
    const focus = window.document.querySelector(
      result?.question?.answered ? ".i-story" : ".i-trace, .i-await, .i-story",
    );
    if (focus && focus.getBoundingClientRect().top > 80)
      focus.scrollIntoView({
        block: "start",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
  }, [result, phase]);
  async function changeActor(next: string) {
    if (switching || busy) return;
    setSwitching(true);
    stop();
    setResult(undefined);
    setError("");
    setAnswer("");
    try {
      await switchActor(next);
    } catch {
      setError("Could not change reviewer. Try again.");
    } finally {
      setSwitching(false);
    }
  }
  const denial = job
    ? can("view_job", { branch: job.agency, assignedTechId: job.technician.id })
        .reason
    : (lead || email || current?.invoiceId) && !canUseTool(role, "get_invoices")
      ? "Your role cannot see invoices."
      : undefined;
  const available = !!current && !switching && !loading && !actorError;
  const showMasked = mask && showMask;
  const inputs = result?.inputs ?? [];
  const title = lead
    ? "Another travel charge?"
    : job
      ? job.kind === "revisite"
        ? "Is this return still needed?"
        : "Check this visit"
      : t("Enquête", "Investigation");
  const ready = phase === "idle" || phase === "error";
  return (
    <main className="product i-case" data-phase={phase}>
      <nav className="p-between">
        <Link
          className="p-link"
          href={job ? `/case/${job.id}?investigate=0` : "/queue?group=billing"}
        >
          <ArrowLeft size={16} />
          {job
            ? t("Intervention", "Visit")
            : t("File de facturation", "Billing queue")}
        </Link>
        <ActorPicker
          id={actor.id}
          disabled={busy || switching || loading || !directory}
          change={changeActor}
        />
        {directory && !denial && <CasePicker cases={directory.cases} />}
      </nav>
      <h1>{denial ? "Case access" : title}</h1>
      {actorError && <p role="alert">{actorError}</p>}
      {denial ? (
        <section className="i-paper fil-card i-denied">
          <LockKeyhole size={28} />
          <h2>{denial}</h2>
          <Tools title={role} />
          <Link className="p-link" href="/case/PLAN-2026-0087">
            Open scheduled visit · PLAN-2026-0087 <ArrowRight size={17} />
          </Link>
        </section>
      ) : (
        <div
          className={"i-layout" + (lead || steps.length ? " i-with-rail" : "")}
        >
          <article className="i-paper fil-card">
            <header className="i-letter">
              <div className="p-between">
                <span className="p-row">
                  {job ? (
                    <>
                      <CalendarDays size={19} aria-label="Planned visit" />
                      Planned visit ·{" "}
                    </>
                  ) : (
                    <Mail size={17} />
                  )}
                  {lead ? t("Comptabilité · Lyon", "Lyon accounting") : id}
                </span>
                {(lead || current || job) && (
                  <time>
                    {date(
                      lead ? mail.date : (job?.date ?? current!.date),
                      true,
                    )}
                    {lead && " · " + mail.date.slice(11, 16)}
                  </time>
                )}
              </div>
              <div className="i-sender">
                {privacy ? (
                  <Scramble
                    parts={[{ from: sender, to: mask.sender }]}
                    onDone={
                      mask.body.masked || mask.heading.masked
                        ? undefined
                        : startMasked
                    }
                  />
                ) : showMasked ? (
                  mask.sender
                ) : (
                  sender
                )}
              </div>
              {subject && (
                <div className="i-subject">
                  <span>Subject</span>{" "}
                  {privacy ? (
                    <Scramble
                      parts={maskParts(subject, mask.heading)}
                      onDone={
                        mask.heading.masked && !mask.body.masked
                          ? startMasked
                          : undefined
                      }
                    />
                  ) : showMasked ? (
                    mask.heading.text
                  ) : (
                    subject
                  )}
                </div>
              )}
              <blockquote lang="en">
                {privacy ? (
                  <Scramble
                    parts={maskParts(source, mask.body)}
                    onDone={mask.body.masked ? startMasked : undefined}
                  />
                ) : showMasked ? (
                  mask.body.text
                ) : lead && source === mail.body ? (
                  <>
                    <mark>Again</mark>
                    {source.slice(5)}
                  </>
                ) : (
                  source
                )}
              </blockquote>
              {job?.part && (
                <p>
                  {job.part.label} · <code>{job.part.ref}</code>
                </p>
              )}
              {!received && <small>Translated from the source</small>}
              {received && (
                <small className="i-incoming">
                  {received.text === source
                    ? t(
                        "Message reçu du téléphone",
                        "Message received from phone",
                      )
                    : t(
                        "Nouveau message reçu. Relancez l’enquête pour le traiter.",
                        "New phone message. Run again to investigate it.",
                      )}
                </small>
              )}
            </header>
            <div className="i-guard">
              <ShieldCheck size={18} />
              {privacy ? (
                <>
                  <span role="status">
                    {t("Masquage des données…", "Masking details…")}
                  </span>
                  <button className="p-link" onClick={startMasked}>
                    {t("Passer", "Skip")}
                  </button>
                </>
              ) : mask ? (
                <button
                  className="p-link"
                  role="switch"
                  aria-checked={showMask}
                  onClick={() => setShowMask(!showMask)}
                >
                  {mask.count} {t("masqué(s)", "masked")} ·{" "}
                  {t("Texte masqué", "Masked document")}
                  <span className="i-switch" />
                </button>
              ) : (
                t(
                  "Les noms sont masqués avant lecture par l’IA.",
                  "Names are masked before the AI reads.",
                )
              )}
              <ModelView inputs={inputs} />
            </div>
            {ready && (
              <div className="i-start">
                <Horse state={error ? "blocked" : "idle"} size={86} />
                <div>
                  {error ? (
                    <p role="alert">{error}</p>
                  ) : failed ? (
                    <p>
                      {t(
                        "Service d’enquête indisponible.",
                        "Investigation service unavailable.",
                      )}
                    </p>
                  ) : directory && !available ? (
                    <p>
                      {t(
                        "Aucune enquête pour cette référence.",
                        "No investigation for this reference.",
                      )}
                    </p>
                  ) : (
                    <strong>
                      {lead && /again/i.test(source)
                        ? "Why “again”?"
                        : t("Vérifier les sources", "Check the sources")}
                    </strong>
                  )}
                  {directory && (
                    <small>
                      {directory.mode === "checklist"
                        ? t(
                            "Vérification par règles, sans IA",
                            directory.modeLabel,
                          )
                        : directory.modeLabel}
                    </small>
                  )}
                </div>
                {failed ? (
                  <Button
                    onClick={() => {
                      setFailed(false);
                      setRetry(retry + 1);
                    }}
                  >
                    {t("Réessayer", "Retry")}
                  </Button>
                ) : (
                  <Button disabled={!available} onClick={begin}>
                    {t("Enquêter", "Investigate")}
                    <ArrowRight size={17} />
                  </Button>
                )}
              </div>
            )}
            {ready && (
              <details className="i-capabilities">
                <summary>
                  <ChevronDown size={16} />
                  What can Churro do?
                </summary>
                <Tools title={role} />
                {(lead || job) && (
                  <dl className="i-remit">
                    <div>
                      <dt>Reads</dt>
                      <dd>
                        {lead
                          ? "Emails, invoices, job sheets and contracts"
                          : "Schedule, job sheets, calls and van stock"}
                      </dd>
                    </div>
                    <div>
                      <dt>Checks</dt>
                      <dd>
                        {lead
                          ? "Were the visits covered?"
                          : job?.kind === "revisite"
                            ? "Was this part already fitted?"
                            : "Does the visit match the service history?"}
                      </dd>
                    </div>
                    <div>
                      <dt>Drafts</dt>
                      <dd>
                        {lead
                          ? "Invoice corrections and a reply"
                          : "Next steps for dispatch"}
                      </dd>
                    </div>
                    <div>
                      <dt>Never does</dt>
                      <dd>
                        {lead
                          ? "Issue a refund"
                          : "Cancel a visit without approval"}
                      </dd>
                    </div>
                  </dl>
                )}
              </details>
            )}
            {!ready && !privacy && (
              <div className="i-mode p-between">
                <span role="status">
                  {phase === "preparing"
                    ? t("Préparation…", "Preparing…")
                    : (mode ?? directory?.modeLabel)?.replace(
                        "fixed checklist, no AI",
                        t(
                          "Vérification par règles, sans IA",
                          "fixed checklist, no AI",
                        ),
                      )}
                </span>
                {phase === "running" && (
                  <button className="p-link" onClick={stop}>
                    <Square size={13} />
                    {t("Arrêter", "Stop")}
                  </button>
                )}
                {phase === "done" && (
                  <button className="p-link" onClick={begin}>
                    <RotateCcw size={15} />
                    {t("Relancer", "Run again")}
                  </button>
                )}
              </div>
            )}
            <Trace
              key={steps.length ? "active" : "empty"}
              steps={steps}
              result={result}
              running={phase === "running"}
              lead={lead}
            />
            {result && (
              <>
                <div className="i-story" data-blocked={result.contradiction}>
                  <Conclusion result={result} steps={steps} />
                  {question?.answered && (
                    <Link className="p-link" href="/brain#coverage">
                      {t("Décision mémorisée", "Remembered decision")} ·{" "}
                      {question.answered}
                      <ArrowRight size={16} />
                    </Link>
                  )}
                  {result.refused.length > 0 && (
                    <details>
                      <summary>
                        <LockKeyhole size={16} />
                        {t("Actions bloquées", "Blocked actions")} ·{" "}
                        {result.refused.length}
                      </summary>
                      {result.refused.map((r, i) => (
                        <p key={i}>{r.reason}</p>
                      ))}
                    </details>
                  )}
                  {result.droppedClaimsCount > 0 && (
                    <p>
                      {result.droppedClaimsCount}{" "}
                      {t(
                        "affirmations écartées faute de preuve",
                        "claims dropped for lack of evidence",
                      )}
                    </p>
                  )}
                </div>
                {question && !question.answered ? (
                  <section className="i-question">
                    <h2>{refund ? refundPrompt : question.prompt}</h2>
                    {refund ? (
                      <details>
                        <summary>
                          <ChevronDown size={16} />
                          Why ask?
                        </summary>
                        {question.prompt !== refundPrompt && (
                          <p>{question.prompt}</p>
                        )}
                        <p>{question.impact}</p>
                      </details>
                    ) : (
                      <p>{question.impact}</p>
                    )}
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (answer.trim())
                          void investigate({
                            questionId: question.id,
                            answer: answer.trim(),
                          });
                      }}
                    >
                      {choices?.map((opt) => (
                        <button
                          className="fil-btn secondary"
                          key={opt.answer}
                          type="button"
                          aria-pressed={answer === opt.answer}
                          onClick={() => setAnswer(opt.answer)}
                        >
                          {opt.label}
                        </button>
                      ))}
                      {!choices?.length && (
                        <textarea
                          maxLength={300}
                          required
                          placeholder={t("Votre réponse", "Your answer")}
                          aria-label={t("Réponse", "Answer")}
                          value={answer}
                          onChange={(e) => setAnswer(e.target.value)}
                        />
                      )}
                      <Button disabled={!answer.trim()} type="submit">
                        {t("Continuer", "Continue")}
                        <ArrowRight size={16} />
                      </Button>
                    </form>
                  </section>
                ) : (
                  <Fixes result={result} host={host} />
                )}
              </>
            )}
          </article>
          {(lead || steps.length > 0) && (
            <div className="i-rail">
              {lead && <Phone host={host} />}
              <Steps steps={steps} running={phase === "running"} />
            </div>
          )}
        </div>
      )}
    </main>
  );
}
