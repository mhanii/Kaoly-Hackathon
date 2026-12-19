"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock,
  Search,
  Wrench,
  X,
} from "lucide-react";
import type { PlanJob } from "@/lib/types";
import { Badge, useLang } from "@/components/ui";
import {
  formatCheckKind,
  formatDayShort,
  formatJobKind,
  formatJobStatus,
} from "./sampleData";

type Props = {
  jobs: PlanJob[];
  selectedJob: PlanJob;
  removedJobs: string[];
  onSelect: (job: PlanJob) => void;
};

type FilterKey = "today" | "active" | "flagged" | "paris" | "lyon";

export function JobPickerSheet({
  jobs,
  selectedJob,
  removedJobs,
  onSelect,
}: Props) {
  const { lang, t } = useLang();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<FilterKey>("today");
  const [query, setQuery] = useState("");
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    closeBtnRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const removedSet = useMemo(() => new Set(removedJobs), [removedJobs]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs
      .filter((job) => {
        if (filter === "today" && job.date !== "2026-12-01") return false;
        if (filter === "active" && job.status !== "en_cours") return false;
        if (filter === "flagged" && job.checks.length === 0) return false;
        if (filter === "paris" && job.agency !== "Gennevilliers") return false;
        if (filter === "lyon" && job.agency !== "Vénissieux") return false;
        if (!q) return true;
        return (
          job.client.name.toLowerCase().includes(q) ||
          (job.equipment?.label.toLowerCase().includes(q) ?? false) ||
          (job.equipment?.brand?.toLowerCase().includes(q) ?? false) ||
          job.technician.name.toLowerCase().includes(q) ||
          job.id.toLowerCase().includes(q)
        );
      })
      .slice(0, 50);
  }, [jobs, filter, query]);

  const topCheck = selectedJob.checks[0];
  const isCancelled = removedSet.has(selectedJob.id);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="w-full text-left rounded-2xl bg-white border border-black/[0.08] p-3.5 transition-colors hover:border-black/20 active:bg-neutral-50 min-h-[76px]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--secondary)] mb-1">
              <span className="inline-flex items-center gap-1 font-medium text-[var(--ink)]">
                <Clock className="w-3.5 h-3.5 text-[var(--accent)]" />
                {formatDayShort(selectedJob.date, lang)} · {selectedJob.slot}
              </span>
              <span aria-hidden="true">·</span>
              <span>{selectedJob.agency}</span>
            </div>
            <p className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--ink)] truncate">
              {selectedJob.client.name}
            </p>
            <p className="text-[13px] text-[var(--secondary)] truncate mt-0.5 flex items-center gap-1.5">
              <Wrench className="w-3.5 h-3.5 shrink-0 text-[var(--muted)]" />
              <span>
                {selectedJob.equipment
                  ? `${selectedJob.equipment.label}${selectedJob.equipment.brand ? ` ${selectedJob.equipment.brand}` : ""}`
                  : formatJobKind(selectedJob.kind, t)}
              </span>
              <span className="text-[var(--muted)]">·</span>
              <span className="truncate">{selectedJob.technician.name}</span>
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-neutral-100 px-2.5 min-h-[36px] text-xs font-medium text-[var(--ink)] shrink-0">
            {t("Changer", "Switch")}
            <ChevronDown className="w-4 h-4" />
          </span>
        </div>

        {(topCheck || selectedJob.contract || isCancelled) && (
          <div className="mt-2.5 pt-2.5 border-t border-black/[0.06] flex flex-wrap items-center gap-1.5">
            {isCancelled && (
              <Badge tone="block">
                {t("Visite annulée au bureau", "Visit cancelled at office")}
              </Badge>
            )}
            {topCheck && !isCancelled && (
              <Badge tone={topCheck.severity === "block" ? "block" : "warn"}>
                <AlertTriangle className="w-3.5 h-3.5" />
                {formatCheckKind(topCheck.kind, t)}
              </Badge>
            )}
            {selectedJob.contract && (
              <Badge tone={selectedJob.contract.active ? "success" : "warn"}>
                {t("Contrat", "Contract")} {selectedJob.contract.plan}
                {!selectedJob.contract.active ? ` (${t("échu", "lapsed")})` : ""}
              </Badge>
            )}
            <Badge tone="info">{formatJobStatus(selectedJob.status, t)}</Badge>
          </div>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t("Choisir une intervention", "Choose a job")}
            initial={reduced ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 bg-black/35 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setOpen(false);
            }}
          >
            <motion.div
              initial={reduced ? { y: 0 } : { y: 28, opacity: 0.96 }}
              animate={{ y: 0, opacity: 1 }}
              exit={reduced ? { y: 0 } : { y: 24, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="w-full max-w-[460px] max-h-[84dvh] flex flex-col bg-[#FAFAFA] rounded-t-[24px] sm:rounded-[24px] border border-black/10 shadow-xl overflow-hidden"
            >
              <div className="bg-white px-4 pt-4 pb-3 border-b border-black/[0.06]">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div>
                    <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
                      {t("Choisir l'intervention", "Pick today's job")}
                    </h2>
                    <p className="text-xs text-[var(--secondary)]">
                      {t(
                        `${jobs.length} interventions planifiées (1–5 déc.)`,
                        `${jobs.length} planned jobs (1–5 Dec)`,
                      )}
                    </p>
                  </div>
                  <button
                    ref={closeBtnRef}
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label={t("Fermer", "Close")}
                    className="w-11 h-11 rounded-full bg-neutral-100 hover:bg-neutral-200 inline-flex items-center justify-center text-[var(--ink)]"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <label className="relative block">
                  <Search className="w-4 h-4 text-[var(--muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t(
                      "Client, machine ou technicien…",
                      "Customer, machine or technician…",
                    )}
                    className="w-full min-h-[44px] pl-10 pr-3 rounded-xl bg-[#FAFAFA] border border-black/10 text-[15px] text-[var(--ink)] placeholder:text-[var(--muted)]"
                  />
                </label>

                <div className="flex gap-1.5 overflow-x-auto pt-2.5 pb-0.5">
                  {(
                    [
                      ["today", t("1 déc.", "1 Dec")],
                      ["active", t("En cours", "In progress")],
                      ["flagged", t("Alertes", "Flagged")],
                      ["paris", "Gennevilliers"],
                      ["lyon", "Vénissieux"],
                    ] as const
                  ).map(([key, label]) => {
                    const active = filter === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setFilter(key)}
                        className={`min-h-[38px] px-3.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors ${
                          active
                            ? "bg-[var(--accent)] text-white"
                            : "bg-white border border-black/10 text-[var(--secondary)] hover:bg-neutral-100"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="overflow-y-auto p-3 space-y-2 flex-1">
                {filtered.length === 0 ? (
                  <div className="rounded-2xl bg-white border border-black/[0.06] p-6 text-center text-sm text-[var(--secondary)]">
                    {t(
                      "Aucune intervention trouvée avec ce filtre.",
                      "No job matches this filter.",
                    )}
                  </div>
                ) : (
                  filtered.map((job) => {
                    const isCurrent = job.id === selectedJob.id;
                    const firstCheck = job.checks[0];
                    const cancelled = removedSet.has(job.id);
                    return (
                      <button
                        key={job.id}
                        type="button"
                        onClick={() => {
                          onSelect(job);
                          setOpen(false);
                        }}
                        className={`w-full text-left rounded-2xl p-3.5 border transition-colors min-h-[68px] ${
                          isCurrent
                            ? "bg-[#e8f4ef] border-[var(--accent)]/40"
                            : "bg-white border-black/[0.06] hover:border-black/20"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[15px] font-semibold text-[var(--ink)] truncate">
                              {job.client.name}
                            </p>
                            <p className="text-xs text-[var(--secondary)] mt-0.5 truncate">
                              {job.equipment
                                ? `${job.equipment.label}${job.equipment.brand ? ` ${job.equipment.brand}` : ""}`
                                : formatJobKind(job.kind, t)}
                              {" · "}
                              {job.slot}
                            </p>
                          </div>
                          {isCurrent && (
                            <CheckCircle2 className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" />
                          )}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="inline-flex items-center gap-1 text-[var(--muted)]">
                            <Building2 className="w-3 h-3" />
                            {job.agency}
                          </span>
                          <span className="text-[var(--muted)]">·</span>
                          <span className="text-[var(--secondary)]">
                            {job.technician.name}
                          </span>
                          {cancelled && (
                            <Badge tone="block">
                              {t("Annulée", "Cancelled")}
                            </Badge>
                          )}
                          {firstCheck && !cancelled && (
                            <Badge
                              tone={
                                firstCheck.severity === "block"
                                  ? "block"
                                  : "warn"
                              }
                            >
                              {formatCheckKind(firstCheck.kind, t)}
                            </Badge>
                          )}
                          {job.contract && (
                            <Badge
                              tone={job.contract.active ? "success" : "warn"}
                            >
                              {job.contract.plan}
                            </Badge>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
