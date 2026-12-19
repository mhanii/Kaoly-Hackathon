"use client";

import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  FileText,
  Radio,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
} from "lucide-react";
import type {
  AuditEntry,
  PlanJob,
  Proposal,
  ThreadEvent,
} from "@/lib/types";
import type { Decision } from "@/lib/store";
import { Badge, useLang } from "@/components/ui";
import {
  formatCheckKind,
  formatEur,
  formatEventKind,
  formatProposalKind,
} from "./sampleData";

type Props = {
  job: PlanJob;
  baseEvents: ThreadEvent[];
  baseProposals: Proposal[];
  liveEvents: ThreadEvent[];
  liveProposals: Proposal[];
  decided: Record<string, Decision>;
  journal: AuditEntry[];
  pendingCount: number;
  simulateOffline: boolean;
  onToggleSimulateOffline: () => void;
  onResetDemo: () => void;
};

export function OfficeLivePane({
  job,
  baseEvents,
  baseProposals,
  liveEvents,
  liveProposals,
  decided,
  journal,
  pendingCount,
  simulateOffline,
  onToggleSimulateOffline,
  onResetDemo,
}: Props) {
  const { lang, t } = useLang();
  const reduced = useReducedMotion();

  const allEvents = [...baseEvents, ...liveEvents];
  const mergedProposals = (() => {
    const seen = new Set<string>();
    const list: Proposal[] = [];
    for (const p of [...liveProposals, ...baseProposals]) {
      if (!seen.has(p.id)) {
        seen.add(p.id);
        list.push(p);
      }
    }
    return list;
  })();

  // Store journal is newest-last; display most recent first
  const jobJournal = journal
    .filter((j) => j.threadId === job.id)
    .slice(-5)
    .reverse();

  return (
    <aside
      aria-label={t(
        "Aperçu en direct côté bureau",
        "Live view of what the office receives",
      )}
      className="flex flex-col gap-4"
    >
      {/* Top status bar for desktop demo */}
      <div className="rounded-2xl bg-white border border-black/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
              {t(
                "Ce que le bureau reçoit en direct",
                "What the office receives live",
              )}
            </h2>
          </div>
          <p className="text-[13px] text-[var(--secondary)] mt-0.5">
            {t(
              "Même fil synchronisé entre le téléphone et les onglets du bureau.",
              "Same thread synced live between the phone and office tabs.",
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/fil/${job.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-3.5 rounded-full bg-[#e8f4ef] hover:bg-[#d7ebe2] text-[var(--accent)] text-[13px] font-semibold inline-flex items-center gap-1.5 transition-colors"
          >
            {t("Ouvrir le fil bureau", "Open office thread")}
            <ArrowUpRight className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {/* Selected job + existing plan checks */}
      <div className="rounded-2xl bg-white border border-black/[0.08] p-4 space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <p className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
              {job.client.name}
            </p>
            <p className="text-[13px] text-[var(--secondary)] mt-0.5">
              {job.equipment
                ? `${job.equipment.label}${job.equipment.brand ? ` · ${job.equipment.brand}` : ""}`
                : t("Intervention terrain", "Field visit")}
              {" · "}
              {job.agency} · {job.slot} · {job.technician.name}
            </p>
          </div>
          <span className="font-mono text-[11px] px-2.5 py-1 rounded-lg bg-[#FAFAFA] border border-black/[0.06] text-[var(--secondary)]">
            {job.id}
          </span>
        </div>

        {job.checks.length > 0 && (
          <div className="space-y-2 pt-1">
            {job.checks.map((chk, idx) => (
              <div
                key={`${chk.kind}-${idx}`}
                className={`rounded-xl p-3 border text-[13px] ${
                  chk.severity === "block"
                    ? "bg-[#ffedeb] border-[#ad3024]/20 text-[#7c1f16]"
                    : "bg-[#fff8eb] border-[#874800]/20 text-[#6d3a00]"
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{chk.title}</span>
                  <span className="ml-auto text-[11px] font-medium opacity-80">
                    {formatCheckKind(chk.kind, t)}
                  </span>
                </div>
                <p className="mt-1 leading-snug">{chk.detail}</p>
                {chk.evidence.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {chk.evidence.map((ev, eIdx) => (
                      <span
                        key={`${ev.rowId}-${eIdx}`}
                        className="font-mono text-[11px] px-2 py-0.5 rounded bg-white/80 border border-black/[0.08] text-[var(--ink)]"
                      >
                        {ev.file} · {ev.rowId}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live Proposals ready for human approval */}
      <div className="rounded-2xl bg-white border border-black/[0.08] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[var(--ink)] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
            {t("Propositions issues des règles", "Rule proposals for the office")}
          </h3>
          <span className="font-mono text-xs text-[var(--muted)]">
            {mergedProposals.length}
          </span>
        </div>

        {mergedProposals.length === 0 ? (
          <div className="rounded-xl bg-[#FAFAFA] border border-dashed border-black/15 p-4 text-[13.5px] text-[var(--secondary)] leading-relaxed">
            {pendingCount > 0
              ? t(
                  `${pendingCount} note(s) en attente hors réseau sur le téléphone. Dès le retour du réseau, les propositions apparaîtront ici.`,
                  `${pendingCount} note(s) queued offline on the phone. Proposals will appear here once reconnected.`,
                )
              : t(
                  "Aucune note envoyée sur ce dossier pour l'instant. Maintenez le bouton vocal à gauche ou touchez une note prête pour voir le bureau se remplir en direct.",
                  "No note sent on this job yet. Hold the voice button on the left or tap a sample note to watch the office view fill live.",
                )}
          </div>
        ) : (
          <div className="space-y-2.5">
            <AnimatePresence initial={false}>
              {mergedProposals.map((prop) => {
                const kind = formatProposalKind(prop.kind, t);
                const decision = decided[prop.id];
                return (
                  <motion.div
                    key={prop.id}
                    initial={reduced ? { opacity: 1 } : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className="rounded-xl bg-[#FAFAFA] border border-black/[0.08] p-3.5 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge tone={kind.tone}>{kind.label}</Badge>
                        {decision && (
                          <Badge
                            tone={decision === "approve" ? "success" : "block"}
                          >
                            {decision === "approve"
                              ? t("Approuvé", "Approved")
                              : t("Refusé", "Refused")}
                          </Badge>
                        )}
                      </div>
                      {typeof prop.amountHt === "number" && (
                        <span className="font-mono text-sm font-semibold text-[var(--ink)]">
                          {formatEur(prop.amountHt, lang)} excl. VAT
                        </span>
                      )}
                    </div>

                    <p className="text-[14.5px] font-semibold text-[var(--ink)]">
                      {prop.title}
                    </p>
                    <p className="text-[13px] text-[var(--secondary)] leading-snug">
                      {prop.why}
                    </p>

                    {prop.lines && prop.lines.length > 0 && (
                      <div className="rounded-lg bg-white border border-black/[0.06] divide-y divide-black/[0.05] text-xs">
                        {prop.lines.map((line, i) => (
                          <div
                            key={`${line.label}-${i}`}
                            className="px-2.5 py-1.5 flex items-center justify-between gap-2"
                          >
                            <span className="text-[var(--ink)]">
                              {line.qty}× {line.label}
                              {line.coveredBy && (
                                <span className="ml-1.5 text-[var(--accent)] font-medium">
                                  ({line.coveredBy})
                                </span>
                              )}
                            </span>
                            <span className="font-mono text-[var(--secondary)] shrink-0">
                              {formatEur(line.totalHt, lang)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {prop.message && (
                      <div className="rounded-lg bg-white border border-black/[0.06] px-3 py-2 text-xs text-[var(--secondary)]">
                        <span className="font-semibold text-[var(--ink)]">
                          {t(
                            "Message prêt (jamais envoyé seul) :",
                            "Draft message (never sent automatically):",
                          )}
                        </span>{" "}
                        {prop.message}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11.5px] text-[var(--muted)]">
                      <span className="font-mono">
                        {prop.rule.id} · {prop.rule.text}
                      </span>
                      <Link
                        href={`/fil/${job.id}`}
                        className="font-sans font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                      >
                        {prop.needsApproval && !decision
                          ? t(
                              `Décider dans /fil (${prop.owner.name})`,
                              `Review in the case (${prop.owner.name})`,
                            )
                          : t("Voir le fil", "View thread")}
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </Link>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        )}
      </div>

      {/* Live Thread timeline */}
      <div className="rounded-2xl bg-white border border-black/[0.08] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold text-[var(--ink)] flex items-center gap-1.5">
            <FileText className="w-4 h-4 text-[var(--secondary)]" />
            {t("Fil du dossier", "Thread timeline")}
          </h3>
          <span className="font-mono text-xs text-[var(--muted)]">
            {allEvents.length} {t("étapes", "events")}
          </span>
        </div>

        {allEvents.length === 0 ? (
          <p className="text-[13px] text-[var(--secondary)]">
            {t(
              "En attente de la première note terrain sur cette intervention.",
              "Waiting for the first field note on this job.",
            )}
          </p>
        ) : (
          <ol className="space-y-2.5 border-l-2 border-black/[0.07] pl-3.5 ml-1">
            {allEvents.slice(-6).map((ev) => {
              const isNew = ev.kind === "note" || ev.kind === "decision";
              return (
                <li key={ev.id} className="relative">
                  <span
                    aria-hidden="true"
                    className={`w-2.5 h-2.5 rounded-full absolute -left-[20px] top-1.5 border-2 border-white ${
                      isNew ? "bg-[var(--accent)]" : "bg-neutral-400"
                    }`}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--ink)]">
                      {formatEventKind(ev.kind, t)} · {ev.title}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--muted)] shrink-0">
                      {ev.at.includes("T")
                        ? ev.at.slice(11, 16)
                        : ev.at.slice(0, 10)}
                    </span>
                  </div>
                  {ev.detail && (
                    <p className="text-xs text-[var(--secondary)] mt-0.5 leading-snug">
                      {ev.detail}
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>

      {/* Audit snippet + honest demo utility controls */}
      <div className="rounded-2xl bg-white border border-black/[0.08] p-4 space-y-3">
        {jobJournal.length > 0 && (
          <div className="space-y-1.5 pb-2 border-b border-black/[0.06]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--ink)] flex items-center gap-1.5">
                <BookOpen className="w-3.5 h-3.5 text-[var(--secondary)]" />
                {t("Journal récent (ce dossier)", "Recent audit (this job)")}
              </span>
              <Link
                href="/journal"
                className="text-xs font-medium text-[var(--accent)] hover:underline"
              >
                {t("Tout le journal", "Full log")}
              </Link>
            </div>
            {jobJournal.map((entry) => (
              <div
                key={entry.id}
                className="text-xs text-[var(--secondary)] flex items-center gap-1.5"
              >
                {entry.action === "duplicate_blocked" ||
                entry.action === "invalid_blocked" ? (
                  <ShieldAlert className="w-3.5 h-3.5 text-[#ad3024] shrink-0" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                )}
                <span className="truncate flex-1">{entry.summary}</span>
                <span className="font-mono text-[11px] text-[var(--muted)]">
                  {entry.at.slice(11, 16)}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onToggleSimulateOffline}
            aria-pressed={simulateOffline}
            className={`min-h-[44px] px-3.5 rounded-full text-xs font-medium border inline-flex items-center gap-1.5 transition-colors ${
              simulateOffline
                ? "bg-[#fff3d8] border-[#874800]/30 text-[#874800]"
                : "bg-[#FAFAFA] border-black/10 text-[var(--secondary)] hover:bg-neutral-100"
            }`}
          >
            <WifiOff className="w-3.5 h-3.5" />
            {simulateOffline
              ? t("Mode hors réseau actif", "Offline test ON")
              : t("Tester hors réseau", "Test offline mode")}
          </button>

          <button
            type="button"
            onClick={onResetDemo}
            className="min-h-[44px] px-3.5 rounded-full text-xs font-medium bg-[#FAFAFA] border border-black/10 text-[var(--secondary)] hover:bg-neutral-100 inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t("Recommencer la démo", "Reset demo")}
          </button>
        </div>
      </div>
    </aside>
  );
}
