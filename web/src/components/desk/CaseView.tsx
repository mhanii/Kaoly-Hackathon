"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  FileText,
  Lock,
  LockOpen,
  Mic,
  Scale,
  ShieldBan,
  SlidersHorizontal,
  UserCheck,
  X,
} from "lucide-react";
import type { AuditEntry, Proposal, QueueCase, Thread } from "@/lib/types";
import { useSession } from "@/lib/store";
import { Badge, useLang } from "@/components/ui";
import { AGENTS, agentForProposalKind } from "./agents";
import { eventTitle, proposalTitle, ruleText } from "./labels";

type Props = {
  queueCase: QueueCase;
  thread: Thread | null;
  secondaryProposals: Proposal[];
  allCaseIds: string[];
  index: number;
};

function formatEur(n: number, lang: "en" | "fr"): string {
  return new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function CaseView({
  queueCase,
  thread,
  secondaryProposals,
  allCaseIds,
  index,
}: Props) {
  const { lang, t } = useLang();
  const router = useRouter();
  const reduced = useReducedMotion();
  const {
    journal,
    events: liveEventsByJob,
    proposals: liveProposalsByJob,
    decided,
    removedJobs,
    notes,
    decide,
  } = useSession();

  const liveProps = useMemo(
    () => liveProposalsByJob[queueCase.id] ?? [],
    [liveProposalsByJob, queueCase.id],
  );

  // Combine live technician proposals + primary case proposal + secondary proposals
  const allProposals = useMemo(() => {
    const map = new Map<string, Proposal>();
    for (const p of [...liveProps, queueCase.proposal, ...secondaryProposals]) {
      if (p.signature || map.size === 0) map.set(p.id, p);
    }
    return [...map.values()];
  }, [liveProps, queueCase.proposal, secondaryProposals]);

  const [selectedProposalId, setSelectedProposalId] = useState<string>(
    allProposals[0]?.id ?? queueCase.proposal.id,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeProposal =
    allProposals.find((p) => p.id === selectedProposalId) ??
    allProposals[0] ??
    queueCase.proposal;

  const currentDecision = decided[activeProposal.id];
  const latestAuditForProposal: AuditEntry | undefined = useMemo(() => {
    for (let i = journal.length - 1; i >= 0; i--) {
      const e = journal[i];
      if (e.proposalId === activeProposal.id) return e;
    }
    return undefined;
  }, [journal, activeProposal.id]);

  const prevId = index > 0 ? allCaseIds[index - 1] : null;
  const nextId =
    index >= 0 && index < allCaseIds.length - 1
      ? allCaseIds[index + 1]
      : allCaseIds[0] && allCaseIds[0] !== queueCase.id
        ? allCaseIds[0]
        : null;

  const canDecide = Boolean(activeProposal.signature) && !currentDecision;

  const handleDecide = useCallback(
    async (action: "approve" | "reject") => {
      if (busy || !activeProposal.signature) return;
      setBusy(true);
      setError(null);
      try {
        const entry = await decide(
          activeProposal,
          action,
          activeProposal.owner.name || "Operations",
        );
        if (entry.action.endsWith("_blocked")) {
          setError(entry.summary);
        }
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : t(
                "Décision non enregistrée. Réessayez.",
                "Decision could not be recorded. Try again.",
              ),
        );
      } finally {
        setBusy(false);
      }
    },
    [activeProposal, busy, decide, t],
  );

  const goNext = useCallback(() => {
    if (nextId) router.push(`/case/${nextId}`);
  }, [nextId, router]);

  const goPrev = useCallback(() => {
    if (prevId) router.push(`/case/${prevId}`);
  }, [prevId, router]);

  // Keyboard shortcuts: A approve, R refuse, Left/Right arrows to move, Enter after decision -> next
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }

      if ((e.key === "a" || e.key === "A") && canDecide) {
        e.preventDefault();
        void handleDecide("approve");
      } else if ((e.key === "r" || e.key === "R") && canDecide) {
        e.preventDefault();
        void handleDecide("reject");
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        goNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goPrev();
      } else if (e.key === "Enter" && currentDecision && nextId) {
        e.preventDefault();
        goNext();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canDecide, currentDecision, goNext, goPrev, handleDecide, nextId]);

  const agentSpec =
    activeProposal.id === queueCase.proposal.id
      ? AGENTS[queueCase.groupId]
      : agentForProposalKind(activeProposal.kind);

  const timelineEvents = useMemo(() => {
    const base = thread?.events ?? [];
    const extra = liveEventsByJob[queueCase.id] ?? [];
    return [...base, ...extra];
  }, [thread?.events, liveEventsByJob, queueCase.id]);

  const latestVoiceNote = notes[queueCase.id];
  const isCancelled = removedJobs.includes(queueCase.id);

  return (
    <main className="mx-auto w-full max-w-[1360px] px-4 sm:px-6 pt-3.5 pb-10">
      {/* Compact top bar (~52px) — keeps full 5-step loop above the fold at 1440x900 */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-black/[0.06]">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="min-h-[44px] px-3 rounded-full bg-white border border-black/[0.08] hover:bg-neutral-100 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)] shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            {t("File", "Queue")}
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-[20px] sm:text-[23px] font-semibold tracking-[-0.03em] text-[var(--ink)] truncate">
                {queueCase.client}
              </h1>
              {isCancelled && (
                <Badge tone="success">
                  {t("Retiré du planning", "Removed from plan")}
                </Badge>
              )}
            </div>
            <p className="text-xs text-[var(--secondary)] truncate flex items-center gap-1.5">
              <span>{queueCase.agency}</span>
              <span>·</span>
              <span className="font-mono">{queueCase.date}</span>
              {thread?.job.equipment && (
                <>
                  <span>·</span>
                  <span>
                    {thread.job.equipment.label}
                    {thread.job.equipment.brand
                      ? ` ${thread.job.equipment.brand}`
                      : ""}
                  </span>
                </>
              )}
              <span>·</span>
              <span className="font-mono text-[var(--muted)]">{queueCase.id}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {thread && (
            <Link
              href={`/technicien?job=${queueCase.id}`}
              className="min-h-[44px] px-3 rounded-full bg-white border border-black/[0.08] hover:bg-neutral-100 text-xs font-medium text-[var(--secondary)] hover:text-[var(--ink)] inline-flex items-center gap-1.5 transition-colors"
            >
              <Mic className="w-3.5 h-3.5 text-[var(--accent)]" />
              {t("Ajouter une note vocale", "Add a voice note")}
            </Link>
          )}

          {allCaseIds.length > 1 && (
            <div className="inline-flex items-center gap-1 bg-white border border-black/[0.08] rounded-full p-0.5">
              <button
                type="button"
                disabled={!prevId}
                onClick={goPrev}
                aria-label={t("Dossier précédent (←)", "Previous case (Left arrow)")}
                className="w-10 h-10 rounded-full hover:bg-neutral-100 inline-flex items-center justify-center text-[var(--ink)]"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono text-xs text-[var(--secondary)] px-1.5 tabular-nums">
                {index >= 0 ? `${index + 1}/${allCaseIds.length}` : `—/${allCaseIds.length}`}
              </span>
              <button
                type="button"
                disabled={!nextId}
                onClick={goNext}
                aria-label={t("Dossier suivant (→)", "Next case (Right arrow)")}
                className="w-10 h-10 rounded-full hover:bg-neutral-100 inline-flex items-center justify-center text-[var(--ink)]"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ABOVE-THE-FOLD 5-STEP LOOP + AGENT BOUNDARY RAIL (designed to fit cleanly inside 1440x900) */}
      <div className="mt-3.5 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_316px] gap-4 items-start">
        <div className="space-y-3">
          {/* STEP 1 (Source rows) -> STEP 2 (Company rule) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* 1. Source rows */}
            <section className="rounded-[16px] bg-white border border-black/[0.06] p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5 text-[var(--accent)]" />
                  1. {t("Lignes sources", "Source rows")}
                </h2>
                <span className="font-mono text-[11px] text-[var(--muted)]">
                  {activeProposal.evidence.length}{" "}
                  {t("preuve(s)", "row(s)")}
                </span>
              </div>

              {activeProposal.evidence.length === 0 ? (
                <p className="text-[13px] text-[var(--secondary)]">
                  {t(
                    "Aucune anomalie relevée dans les exports pour ce dossier.",
                    "No exception row found in exports for this job.",
                  )}
                </p>
              ) : (
                <ul className="space-y-1.5">
                  {activeProposal.evidence.slice(0, 3).map((ev, idx) => (
                    <li
                      key={`${ev.rowId}-${idx}`}
                      className="rounded-xl bg-[#FAFAFA] border border-black/[0.05] px-2.5 py-2 text-[12.5px]"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                        <span className="font-semibold text-[var(--ink)]">
                          {ev.rowId}
                        </span>
                        <span className="text-[var(--muted)] truncate">
                          {ev.file}
                          {ev.date ? ` · ${ev.date}` : ""}
                        </span>
                      </div>
                      <p className="text-[var(--secondary)] mt-0.5 leading-snug line-clamp-2">
                        {ev.quote}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* 2. Company rule */}
            <section className="rounded-[16px] bg-white border border-black/[0.06] p-3.5 flex flex-col justify-between gap-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] flex items-center gap-1.5">
                    <Scale className="w-3.5 h-3.5 text-[var(--accent)]" />
                    2. {t("Règle d'entreprise", "Company rule")}
                  </h2>
                  <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#FAFAFA] border border-black/[0.06] text-[var(--ink)]">
                    {activeProposal.rule.id}
                  </span>
                </div>
                <p className="text-[13.5px] text-[var(--ink)] leading-relaxed">
                  {ruleText(activeProposal, lang)}
                </p>
              </div>

              <div className="pt-2 border-t border-black/[0.06] flex items-center justify-between gap-2 text-xs">
                <span className="text-[var(--muted)] inline-flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5" />
                  {t("Décideur :", "Owner:")}{" "}
                  <strong className="font-medium text-[var(--ink)]">
                    {activeProposal.owner.name}
                  </strong>
                </span>
                <Link
                  href="/brain"
                  className="font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  {t("Règle dans Brain", "Edit in Brain")}
                </Link>
              </div>
            </section>
          </div>

          {/* STEP 3 (Agent's draft) */}
          <section className="rounded-[16px] bg-white border border-black/[0.06] p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[var(--accent)]" />
                3. {t("Brouillon préparé par", "Agent's draft by")}{" "}
                <span className="text-[var(--ink)] font-semibold">
                  {lang === "fr" ? agentSpec.nameFr : agentSpec.nameEn}
                </span>
              </h2>
              <div className="flex items-center gap-2">
                {activeProposal.kind === "block_invoice" && (
                  <Badge tone="block">
                    {t("Surfacturation bloquée", "Overcharge blocked")}
                  </Badge>
                )}
                {activeProposal.amountHt != null && (
                  <span className="font-mono text-[15px] font-semibold text-[var(--ink)] tabular-nums">
                    {formatEur(activeProposal.amountHt, lang)}{" "}
                    <span className="text-xs font-normal text-[var(--muted)]">
                      {t("HT", "excl. VAT")}
                    </span>
                  </span>
                )}
              </div>
            </div>

            <div>
              <h3 className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
                {proposalTitle(activeProposal, lang)}
              </h3>
              <p className="text-[13.5px] text-[var(--secondary)] mt-0.5 leading-snug">
                {activeProposal.why}
              </p>
            </div>

            {activeProposal.lines && activeProposal.lines.length > 0 && (
              <div className="rounded-xl bg-[#FAFAFA] border border-black/[0.06] divide-y divide-black/[0.05] text-[13px]">
                {activeProposal.lines.map((l, idx) => (
                  <div
                    key={`${l.label}-${idx}`}
                    className="px-3 py-1.5 flex items-center justify-between gap-2"
                  >
                    <span className="text-[var(--ink)]">
                      {l.qty} × {l.label}
                      {l.coveredBy && (
                        <span className="ml-2 text-xs text-[var(--accent)] font-medium">
                          ({l.coveredBy})
                        </span>
                      )}
                    </span>
                    <span className="font-mono font-medium text-[var(--ink)] tabular-nums shrink-0">
                      {formatEur(l.totalHt, lang)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {activeProposal.message && (
              <div className="rounded-xl bg-[#FAFAFA] border border-black/[0.06] px-3.5 py-2.5 text-[13px] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent)]">
                    {t(
                      "Message client prêt (en français — rien n'est envoyé seul)",
                      "Customer draft ready (in French — never sent automatically)",
                    )}
                  </span>
                </div>
                <p lang="fr" className="text-[var(--ink)] leading-snug">
                  {activeProposal.message}
                </p>
              </div>
            )}
          </section>

          {/* STEP 4 (Human gate: Approve / Refuse) -> STEP 5 (Logged) */}
          <section className="rounded-[16px] bg-white border border-black/[0.08] overflow-hidden">
            {/* Animated visual Gate bar — visibly opens (emerald) or closes (red) on decision */}
            <AnimatePresence mode="wait" initial={false}>
              {!currentDecision ? (
                <motion.div
                  key="gate-pending"
                  initial={reduced ? { opacity: 1 } : { opacity: 0.7 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16 }}
                  className="p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-8 h-8 rounded-full bg-[#fff3d8] text-[#874800] inline-flex items-center justify-center">
                        <Lock className="w-4 h-4" />
                      </span>
                      <div>
                        <h2 className="font-mono text-[11px] uppercase tracking-wider text-[#874800]">
                          4. {t("Porte de validation humaine", "Human approval gate")}
                        </h2>
                        <p className="text-[13.5px] font-medium text-[var(--ink)]">
                          {activeProposal.signature
                            ? t(
                                `En attente d'accord : ${activeProposal.owner.name}`,
                                `Waiting for ${activeProposal.owner.name} (${activeProposal.owner.role})`,
                              )
                            : t(
                                "Aucune action à valider sur ce dossier.",
                                "No pending proposal on this case.",
                              )}
                        </p>
                      </div>
                    </div>

                    <div className="hidden sm:flex items-center gap-1.5 font-mono text-[11px] text-[var(--muted)]">
                      <kbd className="px-1.5 py-0.5 rounded bg-[#FAFAFA] border border-black/10 text-[var(--ink)]">
                        A
                      </kbd>
                      <span>{t("Approuver", "Approve")}</span>
                      <kbd className="ml-1.5 px-1.5 py-0.5 rounded bg-[#FAFAFA] border border-black/10 text-[var(--ink)]">
                        R
                      </kbd>
                      <span>{t("Refuser", "Refuse")}</span>
                      <kbd className="ml-1.5 px-1.5 py-0.5 rounded bg-[#FAFAFA] border border-black/10 text-[var(--ink)]">
                        ← →
                      </kbd>
                      <span>{t("Suivant", "Move")}</span>
                    </div>
                  </div>

                  {activeProposal.signature && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDecide("approve")}
                        className="fil-btn primary min-h-[48px] px-6 text-[15px]"
                      >
                        <Check className="w-4 h-4" />
                        {t("Approuver (A)", "Approve (A)")}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDecide("reject")}
                        className="fil-btn secondary min-h-[48px] px-5 text-[15px]"
                      >
                        <X className="w-4 h-4" />
                        {t("Refuser (R)", "Refuse (R)")}
                      </button>
                    </div>
                  )}

                  {error && (
                    <p
                      role="alert"
                      className="rounded-xl bg-[#ffedeb] text-[#ad3024] px-3 py-2 text-xs font-medium"
                    >
                      {error}
                    </p>
                  )}
                </motion.div>
              ) : currentDecision === "approve" ? (
                <motion.div
                  key="gate-approved"
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className="p-4 bg-[#e8f4ef]/75 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-full bg-[var(--accent)] text-white inline-flex items-center justify-center shrink-0">
                      <LockOpen className="w-5 h-5" />
                    </span>
                    <div>
                      <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent)]">
                        4. {t("Porte ouverte — approuvé", "Gate opened — approved")}
                      </p>
                      <p className="text-[14.5px] font-semibold text-[var(--ink)]">
                        {activeProposal.kind === "cancel_visit"
                          ? t(
                              "Retour retiré du planning. Confirmez avec le client.",
                              "Return visit removed from the schedule. Customer message ready.",
                            )
                          : activeProposal.message
                            ? t(
                                "Validé : message prêt à l'envoi (jamais envoyé automatiquement).",
                                "Approved: message ready to send (never sent automatically).",
                              )
                            : t(
                                "Décision approuvée et verrouillée.",
                                "Decision approved and locked.",
                              )}
                      </p>
                    </div>
                  </div>

                  {nextId && (
                    <button
                      type="button"
                      onClick={goNext}
                      className="fil-btn primary min-h-[46px] px-5"
                    >
                      {t("Dossier suivant (→)", "Next case (→)")}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </motion.div>
              ) : (
                <motion.div
                  key="gate-refused"
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className="p-4 bg-[#ffedeb]/75 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-10 h-10 rounded-full bg-[#ad3024] text-white inline-flex items-center justify-center shrink-0">
                      <ShieldBan className="w-5 h-5" />
                    </span>
                    <div>
                      <p className="font-mono text-[11px] uppercase tracking-wider text-[#ad3024]">
                        4. {t("Porte fermée — refusé", "Gate closed — refused")}
                      </p>
                      <p className="text-[14.5px] font-semibold text-[var(--ink)]">
                        {t(
                          "Proposition refusée. Aucune action n'a été exécutée.",
                          "Proposal refused. No action was executed.",
                        )}
                      </p>
                    </div>
                  </div>

                  {nextId && (
                    <button
                      type="button"
                      onClick={goNext}
                      className="fil-btn primary min-h-[46px] px-5"
                    >
                      {t("Dossier suivant (→)", "Next case (→)")}
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* STEP 5 (Logged) */}
            <div className="px-4 py-2.5 bg-[#FAFAFA] border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] shrink-0">
                  5. {t("Journalisé", "Logged")}
                </span>
                {latestAuditForProposal ? (
                  <span className="text-[var(--ink)] truncate">
                    {latestAuditForProposal.actor} ·{" "}
                    <span className="font-mono text-[var(--secondary)]">
                      {new Date(latestAuditForProposal.at).toLocaleTimeString(
                        lang,
                        { hour: "2-digit", minute: "2-digit", second: "2-digit" },
                      )}
                    </span>
                    {latestAuditForProposal.inputHash && (
                      <span className="font-mono text-[var(--muted)] ml-1.5">
                        #{latestAuditForProposal.inputHash}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-[var(--secondary)] truncate">
                    {t(
                      "Signature HMAC vérifiée côté serveur · toute décision est enregistrée",
                      "Server HMAC signature verified · every decision is recorded",
                    )}
                  </span>
                )}
              </div>

              <Link
                href="/journal"
                className="font-medium text-[var(--accent)] hover:underline shrink-0"
              >
                {t("Voir le journal", "Open audit log")} →
              </Link>
            </div>
          </section>
        </div>

        {/* RIGHT RAIL: Agent permission card + additional proposals on this case */}
        <aside className="space-y-3">
          {/* Controlled agent permissions card */}
          <div className="rounded-[16px] bg-white border border-black/[0.06] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[14px] font-semibold text-[var(--ink)]">
                {lang === "fr" ? agentSpec.nameFr : agentSpec.nameEn}
              </h2>
              <Badge tone="info">{t("Agent encadré", "Controlled")}</Badge>
            </div>
            <p className="text-xs text-[var(--secondary)] leading-snug">
              {lang === "fr" ? agentSpec.roleFr : agentSpec.roleEn}
            </p>
            <dl className="space-y-2 pt-1.5 border-t border-black/[0.06] text-xs">
              <div>
                <dt className="font-mono text-[10.5px] uppercase tracking-wider text-[var(--muted)]">
                  {t("Peut lire", "May read")}
                </dt>
                <dd className="text-[var(--secondary)] mt-0.5 leading-snug">
                  {lang === "fr" ? agentSpec.mayReadFr : agentSpec.mayReadEn}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10.5px] uppercase tracking-wider text-[var(--accent)]">
                  {t("Peut préparer", "May draft")}
                </dt>
                <dd className="text-[var(--ink)] mt-0.5 leading-snug">
                  {lang === "fr" ? agentSpec.mayDraftFr : agentSpec.mayDraftEn}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-[10.5px] uppercase tracking-wider text-[#ad3024]">
                  {t("Ne peut jamais faire", "Can never do")}
                </dt>
                <dd className="text-[#7c1f16] font-medium mt-0.5 leading-snug">
                  {lang === "fr" ? agentSpec.canNeverFr : agentSpec.canNeverEn}
                </dd>
              </div>
            </dl>
          </div>

          {/* Switch between proposals on the same case (e.g. Cancel visit + Customer message) */}
          {allProposals.length > 1 && (
            <div className="rounded-[16px] bg-white border border-black/[0.06] p-3.5 space-y-2">
              <h3 className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)]">
                {t(
                  `Propositions sur ce dossier (${allProposals.length})`,
                  `Proposals on this case (${allProposals.length})`,
                )}
              </h3>
              <div className="space-y-1.5">
                {allProposals.map((p) => {
                  const selected = p.id === activeProposal.id;
                  const state = decided[p.id];
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedProposalId(p.id);
                        setError(null);
                      }}
                      className={`w-full text-left rounded-xl px-3 py-2 min-h-[44px] border text-xs transition-colors flex items-center justify-between gap-2 ${
                        selected
                          ? "bg-[#e8f4ef] border-[var(--accent)]/35 text-[var(--ink)] font-semibold"
                          : "bg-[#FAFAFA] border-black/[0.06] text-[var(--secondary)] hover:bg-neutral-100"
                      }`}
                    >
                      <span className="truncate">{proposalTitle(p, lang)}</span>
                      {state && (
                        <Badge tone={state === "approve" ? "success" : "info"}>
                          {state === "approve"
                            ? t("OK", "Approved")
                            : t("Refusé", "Refused")}
                        </Badge>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Latest technician voice note if present */}
          {latestVoiceNote && (
            <div className="rounded-[16px] bg-white border border-black/[0.06] p-3.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent)] flex items-center gap-1">
                  <Mic className="w-3.5 h-3.5" />
                  {t("Note vocale reçue", "Voice note received")}
                </span>
                <span className="font-mono text-[11px] text-[var(--muted)]">
                  {latestVoiceNote.readBy === "ai" ? "AI" : "Rules"} ·{" "}
                  {latestVoiceNote.ms} ms
                </span>
              </div>
              <p lang="fr" className="text-[var(--ink)] leading-snug">
                « {latestVoiceNote.transcript} »
              </p>
            </div>
          )}
        </aside>
      </div>

      {/* BELOW THE FOLD (optional): Chronological job history for deep audit */}
      {timelineEvents.length > 0 && (
        <section className="mt-8 pt-6 border-t border-black/[0.06] space-y-3">
          <h2 className="text-[15px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
            {t("Historique complet du dossier", "Full case timeline")} (
            <span className="font-mono">{timelineEvents.length}</span>)
          </h2>
          <ol className="rounded-[16px] bg-white border border-black/[0.06] divide-y divide-black/[0.05]">
            {timelineEvents.map((ev) => (
              <li
                key={ev.id}
                className="px-4 py-3 grid grid-cols-1 sm:grid-cols-[120px_minmax(0,1fr)_auto] gap-1.5 sm:gap-4 text-[13px]"
              >
                <span className="font-mono text-xs text-[var(--muted)]">
                  {ev.at.slice(0, 10)}
                </span>
                <div className="min-w-0">
                  <span className="font-semibold text-[var(--ink)]">
                    {eventTitle(ev, lang)}
                  </span>
                  {ev.actor && (
                    <span className="text-xs text-[var(--muted)] ml-2">
                      · {ev.actor}
                    </span>
                  )}
                  {ev.detail && (
                    <p className="text-xs text-[var(--secondary)] mt-0.5 leading-snug">
                      {ev.detail}
                    </p>
                  )}
                  {ev.evidence && (
                    <p className="font-mono text-[11px] text-[var(--muted)] mt-0.5">
                      {ev.evidence.rowId} · {ev.evidence.file}
                    </p>
                  )}
                </div>
                {ev.amountHt != null && ev.kind !== "part" && (
                  <span className="font-mono text-xs font-semibold text-[var(--ink)] tabular-nums">
                    {formatEur(ev.amountHt, lang)}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </main>
  );
}
