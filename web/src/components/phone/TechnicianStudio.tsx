"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertCircle,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  Trash2,
  WifiOff,
  Zap,
} from "lucide-react";
import type { NoteResult, PlanJob, Thread, ThreadEvent } from "@/lib/types";
import { useLang } from "@/components/ui";
import { JobPickerSheet } from "./JobPickerSheet";
import { NoteFeedbackPanel } from "./NoteFeedbackPanel";
import { OfficeLivePane } from "./OfficeLivePane";
import { VoiceRecorderDock } from "./VoiceRecorderDock";
import {
  createOutboxId,
  getOutboxSnapshot,
  getServerOutboxSnapshot,
  saveOutbox,
  subscribeOutbox,
  type PendingNote,
} from "./outbox";
import { FALLBACK_JOBS, SAMPLE_NOTES, type SampleNote } from "./sampleData";
import { submitNoteToApi, usePhoneSession } from "./sessionBridge";

type Props = {
  initialJobs?: PlanJob[];
  initialJobId?: string;
};

type JobOutcomeView = {
  result: NoteResult;
  duplicateDetected: boolean;
  sentAt: string;
};

function subscribeOnlineStatus(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

function getOnlineSnapshot() {
  return typeof navigator !== "undefined" ? !navigator.onLine : false;
}

function getServerOnlineSnapshot() {
  return false;
}

export function TechnicianStudio({ initialJobs, initialJobId }: Props) {
  const { t } = useLang();
  const reduced = useReducedMotion();
  const session = usePhoneSession();

  const [jobs, setJobs] = useState<PlanJob[]>(
    initialJobs && initialJobs.length > 0 ? initialJobs : FALLBACK_JOBS,
  );
  const [selectedId, setSelectedId] = useState<string>(() => {
    const list =
      initialJobs && initialJobs.length > 0 ? initialJobs : FALLBACK_JOBS;
    const fromUrl =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("job")
        : null;
    const wanted = fromUrl ?? initialJobId;
    if (wanted && list.some((j) => j.id === wanted)) {
      return wanted;
    }
    return (
      list.find((j) => j.id === "PLAN-2026-0145")?.id ??
      list.find((j) => j.status === "en_cours")?.id ??
      list[0]?.id ??
      "PLAN-2026-0145"
    );
  });

  const [baseEventsByJob, setBaseEventsByJob] = useState<
    Record<string, ThreadEvent[]>
  >({});
  const [lastOutcomeByJob, setLastOutcomeByJob] = useState<
    Record<string, JobOutcomeView>
  >({});
  const [samplesOpen, setSamplesOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [elapsedWaitingSec, setElapsedWaitingSec] = useState(0);
  const [serverError, setServerError] = useState<string | null>(null);
  const outbox = useSyncExternalStore(
    subscribeOutbox,
    getOutboxSnapshot,
    getServerOutboxSnapshot,
  );
  const browserOffline = useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getServerOnlineSnapshot,
  );
  const [simulateOffline, setSimulateOffline] = useState(false);

  const waitTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const outboxRef = useRef<PendingNote[]>(outbox);
  const isOffline = browserOffline || simulateOffline;

  const selectedJob = useMemo(
    () => jobs.find((j) => j.id === selectedId) ?? jobs[0],
    [jobs, selectedId],
  );

  // Sync outbox ref
  useEffect(() => {
    outboxRef.current = outbox;
  }, [outbox]);

  // Load live plan from /api/plan if initialJobs were not SSR-provided
  useEffect(() => {
    if (initialJobs && initialJobs.length > 0) return;
    let cancelled = false;
    fetch("/api/plan")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { jobs?: PlanJob[] } | null) => {
        if (!cancelled && data?.jobs && data.jobs.length > 0) {
          setJobs(data.jobs);
          const qJob = new URLSearchParams(window.location.search).get("job");
          setSelectedId((prev) => {
            if (qJob && data.jobs!.some((j) => j.id === qJob)) return qJob;
            if (data.jobs!.some((j) => j.id === prev)) return prev;
            return (
              data.jobs!.find((j) => j.id === "PLAN-2026-0145")?.id ??
              data.jobs!.find((j) => j.status === "en_cours")?.id ??
              data.jobs![0].id
            );
          });
        }
      })
      .catch(() => {
        // Keep real Dec 1 fallback subset if API is offline or not yet merged
      });
    return () => {
      cancelled = true;
    };
  }, [initialJobs]);

  // Fetch base thread events for the selected job (powers the desktop live office pane)
  useEffect(() => {
    if (!selectedJob?.id) return;
    if (baseEventsByJob[selectedJob.id]) return;
    let cancelled = false;
    fetch(`/api/thread/${encodeURIComponent(selectedJob.id)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((thread: Thread | null) => {
        if (!cancelled && thread?.events) {
          setBaseEventsByJob((prev) => ({
            ...prev,
            [selectedJob.id]: thread.events,
          }));
        }
      })
      .catch(() => {
        // Thread API not available yet or offline
      });
    return () => {
      cancelled = true;
    };
  }, [selectedJob?.id, baseEventsByJob]);

  const startWaitClock = useCallback(() => {
    setElapsedWaitingSec(0);
    if (waitTimerRef.current) clearInterval(waitTimerRef.current);
    const start = Date.now();
    waitTimerRef.current = setInterval(() => {
      setElapsedWaitingSec(Math.floor((Date.now() - start) / 1000));
    }, 500);
  }, []);

  const stopWaitClock = useCallback(() => {
    if (waitTimerRef.current) {
      clearInterval(waitTimerRef.current);
      waitTimerRef.current = null;
    }
    setElapsedWaitingSec(0);
  }, []);

  useEffect(() => {
    return () => stopWaitClock();
  }, [stopWaitClock]);

  const persistOutbox = useCallback((next: PendingNote[]) => {
    const saved = saveOutbox(next);
    if (!saved.ok && saved.error) {
      setServerError(saved.error);
    }
  }, []);

  const enqueueNote = useCallback(
    (item: Omit<PendingNote, "id" | "createdAt" | "attempts">, reason: string) => {
      const next: PendingNote[] = [
        {
          ...item,
          id: createOutboxId(),
          createdAt: new Date().toISOString(),
          attempts: 1,
          lastError: reason,
        },
        ...outboxRef.current,
      ];
      persistOutbox(next);
    },
    [persistOutbox],
  );

  const sendPayload = useCallback(
    async (
      targetJob: PlanJob,
      input: {
        text?: string;
        audio?: { base64: string; mime: string; durationSec: number };
      },
      opts: { fromOutboxId?: string } = {},
    ): Promise<boolean> => {
      setBusy(true);
      setServerError(null);
      startWaitClock();

      const resp = await submitNoteToApi(
        {
          threadId: targetJob.id,
          text: input.text,
          audio: input.audio
            ? { base64: input.audio.base64, mime: input.audio.mime }
            : undefined,
        },
        { simulateOffline, job: targetJob },
      );

      stopWaitClock();
      setBusy(false);

      if (resp.ok) {
        const added = session.addNote(targetJob.id, resp.result);
        setLastOutcomeByJob((prev) => ({
          ...prev,
          [targetJob.id]: {
            result: resp.result,
            duplicateDetected: added.duplicateDetected,
            sentAt: new Date().toISOString(),
          },
        }));
        setSamplesOpen(false);
        if (opts.fromOutboxId) {
          persistOutbox(
            outboxRef.current.filter((x) => x.id !== opts.fromOutboxId),
          );
        }
        return true;
      }

      if (resp.kind === "offline" || resp.kind === "timeout") {
        if (!opts.fromOutboxId) {
          enqueueNote(
            {
              threadId: targetJob.id,
              clientName: targetJob.client.name,
              text: input.text,
              audio: input.audio,
            },
            resp.message,
          );
        } else {
          persistOutbox(
            outboxRef.current.map((x) =>
              x.id === opts.fromOutboxId
                ? { ...x, attempts: x.attempts + 1, lastError: resp.message }
                : x,
            ),
          );
        }
        setServerError(null);
        return false;
      }

      setServerError(resp.message);
      return false;
    },
    [
      enqueueNote,
      persistOutbox,
      session,
      simulateOffline,
      startWaitClock,
      stopWaitClock,
    ],
  );

  const flushOutbox = useCallback(async () => {
    if (isOffline || busy || outboxRef.current.length === 0) return;
    const queue = [...outboxRef.current].reverse(); // oldest first
    for (const item of queue) {
      const targetJob = jobs.find((j) => j.id === item.threadId) ?? selectedJob;
      if (!targetJob) continue;
      const ok = await sendPayload(
        targetJob,
        { text: item.text, audio: item.audio },
        { fromOutboxId: item.id },
      );
      if (!ok) break; // stop flushing if still offline / error
    }
  }, [busy, isOffline, jobs, selectedJob, sendPayload]);

  // Auto-resend queued notes as soon as network comes back
  useEffect(() => {
    if (!isOffline && outbox.length > 0 && !busy) {
      void flushOutbox();
    }
  }, [isOffline, outbox.length, busy, flushOutbox]);

  const handleSampleClick = async (sample: SampleNote) => {
    if (busy || !selectedJob) return;
    let target = selectedJob;
    if (sample.recommendedJobId) {
      const match = jobs.find((j) => j.id === sample.recommendedJobId);
      if (match) {
        setSelectedId(match.id);
        target = match;
      }
    }
    await sendPayload(target, { text: sample.text });
  };

  const handleResetDemo = () => {
    session.reset();
    setLastOutcomeByJob({});
    setServerError(null);
    setSamplesOpen(true);
    setSimulateOffline(false);
    persistOutbox([]);
  };

  if (!selectedJob) {
    return null;
  }

  const currentOutcome = lastOutcomeByJob[selectedJob.id];
  const liveEvents = session.events[selectedJob.id] ?? [];
  const liveProposals = session.proposals[selectedJob.id] ?? [];
  const baseEvents = baseEventsByJob[selectedJob.id] ?? [];

  return (
    <main className="mx-auto w-full max-w-[1248px] px-0 sm:px-6 py-0 sm:py-6 flex-1">
      <div className="grid grid-cols-1 lg:grid-cols-[400px_minmax(0,1fr)] gap-6 items-start">
        {/* LEFT COLUMN: Phone-width one-hand technician interface */}
        <section
          aria-label={t("Écran technicien mobile", "Technician mobile screen")}
          className="w-full max-w-[430px] mx-auto lg:mx-0 lg:sticky lg:top-6 bg-[#FAFAFA] sm:rounded-[34px] sm:border sm:border-black/10 sm:shadow-[0_12px_36px_rgba(0,0,0,0.06)] flex flex-col overflow-hidden min-h-[calc(100dvh-65px)] sm:min-h-[760px] sm:max-h-[calc(100dvh-96px)]"
        >
          {/* Phone top strip */}
          <div className="bg-white px-4 pt-3 pb-2.5 border-b border-black/[0.06] flex items-center justify-between gap-2">
            <div>
              <h1 className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
                {t("Note de fin d'intervention", "End-of-visit voice note")}
              </h1>
              <p className="text-xs text-[var(--secondary)]">
                {t(
                  "Parlez 10 s · rien n'est envoyé sans validation",
                  "Speak 10s · nothing is sent without approval",
                )}
              </p>
            </div>
            {isOffline && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#fff3d8] text-[#874800] px-2.5 py-1 text-xs font-semibold">
                <WifiOff className="w-3.5 h-3.5" />
                {t("Hors réseau", "Offline")}
              </span>
            )}
          </div>

          {/* Scrollable middle area */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
            {/* Active job selector */}
            <JobPickerSheet
              jobs={jobs}
              selectedJob={selectedJob}
              removedJobs={session.removedJobs}
              onSelect={(job) => {
                setSelectedId(job.id);
                setServerError(null);
              }}
            />

            {/* Offline outbox banner (keep the note & resend) */}
            <AnimatePresence>
              {outbox.length > 0 && (
                <motion.div
                  initial={reduced ? { opacity: 1 } : { opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className="rounded-2xl bg-[#fff8eb] border border-[#874800]/25 p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <WifiOff className="w-4 h-4 text-[#874800] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[13.5px] font-semibold text-[#6d3a00]">
                          {outbox.length === 1
                            ? t(
                                "1 note gardée sur le téléphone",
                                "1 note saved on phone",
                              )
                            : t(
                                `${outbox.length} notes gardées sur le téléphone`,
                                `${outbox.length} notes saved on phone`,
                              )}
                        </p>
                        <p className="text-xs text-[#874800] mt-0.5">
                          {isOffline
                            ? t(
                                "Envoi automatique dès le retour du réseau.",
                                "Will send automatically once back online.",
                              )
                            : t(
                                "Réseau disponible : prêt à renvoyer maintenant.",
                                "Network is back: ready to resend now.",
                              )}
                        </p>
                      </div>
                    </div>
                  </div>

                  <ul className="space-y-1.5">
                    {outbox.map((item) => (
                      <li
                        key={item.id}
                        className="rounded-xl bg-white border border-[#874800]/15 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-[var(--ink)] truncate">
                            {item.clientName}
                          </p>
                          <p className="text-[var(--secondary)] truncate">
                            {item.text
                              ? item.text
                              : t(
                                  `Note vocale (${item.audio?.durationSec ?? 0} s)`,
                                  `Voice note (${item.audio?.durationSec ?? 0}s)`,
                                )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            persistOutbox(
                              outbox.filter((x) => x.id !== item.id),
                            )
                          }
                          aria-label={t(
                            "Supprimer cette note en attente",
                            "Remove queued note",
                          )}
                          className="w-10 h-10 rounded-lg hover:bg-neutral-100 inline-flex items-center justify-center text-[var(--muted)] hover:text-[#ad3024] shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </li>
                    ))}
                  </ul>

                  <button
                    type="button"
                    disabled={busy || isOffline}
                    onClick={() => void flushOutbox()}
                    className="w-full min-h-[44px] rounded-xl bg-[#874800] hover:bg-[#6d3a00] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${busy ? "animate-spin" : ""}`}
                    />
                    {isOffline
                      ? t("En attente du réseau…", "Waiting for network…")
                      : t("Renvoyer maintenant", "Resend now")}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Server error notice */}
            {serverError && (
              <div
                role="alert"
                className="rounded-2xl bg-[#ffedeb] border border-[#ad3024]/20 p-3.5 text-[13px] text-[#7c1f16] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#ad3024]" />
                <span className="leading-snug">{serverError}</span>
              </div>
            )}

            {/* Plain-French structured result after sending a note */}
            {currentOutcome && (
              <NoteFeedbackPanel
                result={currentOutcome.result}
                duplicateDetected={currentOutcome.duplicateDetected}
                busy={busy}
                onReplyMissing={async (answer) => {
                  const combined = `${currentOutcome.result.transcript} — Précision technicien : ${answer}`;
                  await sendPayload(selectedJob, { text: combined });
                }}
              />
            )}

            {/* 1-tap sample notes (always reachable, collapsed gently after result) */}
            <section className="rounded-2xl bg-white border border-black/[0.08] overflow-hidden">
              <button
                type="button"
                onClick={() => setSamplesOpen((v) => !v)}
                aria-expanded={samplesOpen}
                className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-neutral-50 transition-colors"
              >
                <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[var(--ink)]">
                  <Zap className="w-4 h-4 text-[var(--accent)]" />
                  {t(
                    "Notes exemples (1 clic sans micro)",
                    "Sample notes (1 tap, no mic)",
                  )}
                </span>
                {samplesOpen ? (
                  <ChevronUp className="w-4 h-4 text-[var(--muted)]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[var(--muted)]" />
                )}
              </button>

              <AnimatePresence initial={false}>
                {samplesOpen && (
                  <motion.div
                    initial={reduced ? { opacity: 1 } : { height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={reduced ? { opacity: 0 } : { height: 0, opacity: 0 }}
                    transition={{ duration: 0.18 }}
                    className="overflow-hidden border-t border-black/[0.06]"
                  >
                    <div className="p-2.5 space-y-2">
                      {SAMPLE_NOTES.map((sample) => (
                        <button
                          key={sample.id}
                          type="button"
                          disabled={busy}
                          onClick={() => void handleSampleClick(sample)}
                          className="w-full text-left rounded-xl bg-[#FAFAFA] hover:bg-[#e8f4ef]/60 active:bg-[#e8f4ef] border border-black/[0.06] px-3 py-2.5 min-h-[54px] transition-colors"
                        >
                          <p className="text-[13.5px] font-semibold text-[var(--ink)] leading-snug">
                            {t(sample.labelFr, sample.labelEn)}
                          </p>
                          <p className="text-xs text-[var(--secondary)] mt-0.5 leading-snug">
                            {t(sample.hintFr, sample.hintEn)}
                          </p>
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </section>

            {/* Mobile-only quick link to office thread & demo reset */}
            <div className="lg:hidden flex flex-wrap items-center justify-between gap-2 pt-1 pb-2">
              <Link
                href={`/fil/${selectedJob.id}`}
                className="min-h-[44px] px-3.5 rounded-full bg-white border border-black/10 text-xs font-semibold text-[var(--accent)] inline-flex items-center gap-1.5"
              >
                {t("Voir le fil bureau", "View office thread")}
                <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
              <button
                type="button"
                onClick={handleResetDemo}
                className="min-h-[44px] px-3 rounded-full text-xs font-medium text-[var(--secondary)] hover:bg-neutral-100 inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t("Recommencer", "Reset")}
              </button>
            </div>
          </div>

          {/* Sticky bottom thumb dock: Hold-to-Talk + Type */}
          <VoiceRecorderDock
            busy={busy}
            elapsedWaitingSec={elapsedWaitingSec}
            offline={isOffline}
            onSubmitText={async (text) => {
              await sendPayload(selectedJob, { text });
            }}
            onSubmitAudio={async (audio) => {
              await sendPayload(selectedJob, { audio });
            }}
          />
        </section>

        {/* RIGHT COLUMN (Desktop >= lg): Live Office View */}
        <div className="hidden lg:block min-w-0">
          <OfficeLivePane
            job={selectedJob}
            baseEvents={baseEvents}
            liveEvents={liveEvents}
            liveProposals={liveProposals}
            journal={session.journal}
            pendingCount={outbox.length}
            simulateOffline={simulateOffline}
            onToggleSimulateOffline={() => setSimulateOffline((v) => !v)}
            onResetDemo={handleResetDemo}
          />
        </div>
      </div>
    </main>
  );
}
