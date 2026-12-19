"use client";
import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ChevronRight,
  Search,
  CalendarDays,
  Building2,
  ListFilter,
  ChevronDown,
  RotateCcw,
} from "lucide-react";
import type { PlanJob, CheckKind } from "@/lib/types";
import { useSession } from "@/lib/store";
import { useLang, Badge, Button } from "@/components/ui";
import "./desk.css";
export const problem: Record<CheckKind, [string, string]> = {
  already_done: ["Déjà effectuée", "Already completed"],
  double_booked: ["Créneau en conflit", "Double booking"],
  part_missing: ["Pièce manquante", "Missing part"],
  part_on_shelf: ["Pièce disponible", "Part in stock"],
  contract_expired: ["Contrat expiré", "Expired contract"],
};
export const kinds = {
  depannage: ["Dépannage", "Repair"],
  revisite: ["Retour sur site", "Return visit"],
  preventive: ["Entretien", "Maintenance"],
} as const;
const rank = (j: PlanJob) =>
  j.id === "PLAN-2026-0008"
    ? -1
    : Math.min(
        3,
        ...j.checks.map((c) => ({ block: 0, warn: 1, info: 2 })[c.severity]),
      );
export default function Plan({ jobs }: { jobs: PlanJob[] }) {
  const { t, lang } = useLang(),
    { removedJobs, notes } = useSession();
  const [day, setDay] = useState(""),
    [agency, setAgency] = useState(""),
    [check, setCheck] = useState(""),
    [query, setQuery] = useState("");
  const active = jobs
    .filter((j) => !removedJobs.includes(j.id))
    .sort((a, b) => rank(a) - rank(b) || a.date.localeCompare(b.date));
  const flagged = active.filter((j) => j.checks.length);
  const count = (k: CheckKind) =>
    active.filter((j) => j.checks.some((c) => c.kind === k)).length;
  const done = count("already_done");
  const clashes = count("double_booked");
  const norm = (s: string) =>
    s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const rows = active.filter(
    (j) =>
      (!day || j.date === day) &&
      (!agency || j.agency === agency) &&
      (!check ||
        (check === "all"
          ? j.checks.length
          : j.checks.some((c) => c.kind === check))) &&
      norm(
        [
          j.client.name,
          j.client.city,
          j.id,
          j.technician.name,
          j.equipment?.label,
        ].join(" "),
      ).includes(norm(query.trim())),
  );
  const first = rows.find((j) => j.checks.length);
  const issue = first?.checks.find((c) => c.kind === check) ?? first?.checks[0];
  const proof = issue?.evidence.find((r) => r.file.startsWith("factures"));
  const date = (s: string) =>
    new Date(s.slice(0, 10) + "T12:00").toLocaleDateString(lang, {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
  const filter = (
    label: string,
    value: string,
    set: (v: string) => void,
    items: string[],
    icon: React.ReactNode,
    format = (v: string) => v,
  ) => (
    <label className="dfilter">
      {icon}
      <select
        aria-label={label}
        value={value}
        onChange={(e) => set(e.target.value)}
      >
        <option value="">{label}</option>
        {items.map((v) => (
          <option key={v} value={v}>
            {format(v)}
          </option>
        ))}
      </select>
      <ChevronDown size={15} />
    </label>
  );
  return (
    <main className="desk">
      <div className="period">
        <CalendarDays size={17} />
        {t("1 au 5 décembre 2026", "1–5 December 2026")}
      </div>
      <h1>
        {t(
          "Sur " + active.length + " interventions, ",
          "Of " + active.length + " jobs, ",
        )}
        <em>
          {flagged.length} {t("à vérifier", "need review")}
        </em>
      </h1>
      <div className="findings">
        {done > 0 && (
          <button
            aria-pressed={check === "already_done"}
            onClick={() =>
              setCheck(check === "already_done" ? "" : "already_done")
            }
          >
            <i />
            {done} {t("retours à confirmer", "return visits to confirm")}
          </button>
        )}
        {clashes > 0 && (
          <button
            aria-pressed={check === "double_booked"}
            onClick={() =>
              setCheck(check === "double_booked" ? "" : "double_booked")
            }
          >
            <i />
            {clashes}{" "}
            {t("interventions en conflit", "jobs with a scheduling conflict")}
          </button>
        )}
      </div>
      {first && issue && (
        <Link href={"/fil/" + first.id} className="fil-card lead">
          <div className="lead-symbol">
            <svg
              width="48"
              height="48"
              viewBox="0 0 48 48"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="M3 9h10q6 0 10 10t10 10h12M3 29h10q6 0 10-10T33 9h12" />
              <circle cx="23" cy="19" r="5" fill="white" />
              <path d="M3 39h42" strokeDasharray="3 4" />
            </svg>
          </div>
          <div>
            <strong>{first.client.name}</strong>
            <p>
              {issue.kind === "already_done"
                ? t(
                    proof
                      ? "Retour déjà effectué. " +
                          proof.quote +
                          ". À confirmer avec le client."
                      : "Retour déjà effectué. À confirmer avec le client.",
                    "Return already completed. Confirm with the customer.",
                  )
                : t(...problem[issue.kind])}
            </p>
          </div>
          <span className="fil-btn primary">
            {t("Examiner le dossier", "Review job")} <ArrowRight size={18} />
          </span>
        </Link>
      )}
      <div className="filters">
        {filter(
          t("Tous les jours", "All days"),
          day,
          setDay,
          [...new Set(jobs.map((j) => j.date))].sort(),
          <CalendarDays />,
          date,
        )}
        {filter(
          t("Toutes les agences", "All branches"),
          agency,
          setAgency,
          [...new Set(jobs.map((j) => j.agency))],
          <Building2 />,
        )}
        {filter(
          t("Tous les motifs", "All issues"),
          check,
          setCheck,
          ["all", ...new Set(jobs.flatMap((j) => j.checks.map((c) => c.kind)))],
          <ListFilter />,
          (v) =>
            v === "all"
              ? t("À vérifier", "Needs review")
              : t(...problem[v as CheckKind]) +
                " (" +
                count(v as CheckKind) +
                ")",
        )}
        <label className="dsearch">
          <Search size={17} />
          <input
            type="search"
            aria-label={t("Rechercher", "Search")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Client, technicien…", "Customer, technician…")}
          />
        </label>
      </div>
      <section className="fil-card roster">
        <div className="drow headings">
          <span>
            {t("Client", "Customer")} ({rows.length})
          </span>
          <span>{t("Intervention", "Job")}</span>
          <span>{t("Créneau", "Slot")}</span>
          <span>{t("Technicien", "Technician")}</span>
          <span>{t("Contrôle", "Check")}</span>
        </div>
        {rows.map((j) => {
          const c = j.checks.find((c) => c.kind === check) ?? j.checks[0];
          return (
            <Link
              key={j.id}
              className="drow job"
              prefetch={false}
              href={"/fil/" + j.id}
            >
              <div>
                <strong>{j.client.name}</strong>
                <small>
                  {j.client.city || j.agency}
                  {notes[j.id] && (
                    <em> · {t("Note reçue", "Note received")}</em>
                  )}
                </small>
              </div>
              <div>
                {kinds[j.kind][lang === "fr" ? 0 : 1]}
                <small>{j.equipment?.label}</small>
              </div>
              <div>
                {date(j.date)}
                <small>{j.slot}</small>
              </div>
              <div>
                {j.technician.name}
                <small>{j.agency}</small>
              </div>
              <div>
                {c ? (
                  <Badge tone={c.severity}>
                    {t(...problem[c.kind])}
                    {j.checks.length > 1 && " +" + (j.checks.length - 1)}
                  </Badge>
                ) : (
                  <small>{t("Rien à signaler", "No issue")}</small>
                )}
              </div>
              <ChevronRight size={18} />
            </Link>
          );
        })}
        {!rows.length && (
          <div className="empty">
            <p>{t("Aucune intervention trouvée.", "No matching jobs.")}</p>
            <Button
              variant="secondary"
              onClick={() => {
                setDay("");
                setAgency("");
                setCheck("");
                setQuery("");
              }}
            >
              <RotateCcw size={16} />
              {t("Effacer les filtres", "Clear filters")}
            </Button>
          </div>
        )}
      </section>
    </main>
  );
}
