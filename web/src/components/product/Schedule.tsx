"use client";
import Link from "next/link";
import { useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  Building2,
  SlidersHorizontal,
  Mic,
} from "lucide-react";
import type { PlanJob, Check } from "@/lib/types";
import { useSession } from "@/lib/store";
import { Filter, branch, useProduct, normalize } from "./common";
import "./BrainQueue.css";
import "./records.css";

type Visit = Pick<PlanJob, "id" | "date" | "slot" | "agency" | "kind"> & {
  client: string;
  city?: string;
  equipment?: string;
  technician: string;
  checks: (Pick<Check, "kind" | "severity"> & { conflicts?: string[] })[];
};
export default function Schedule({ visits }: { visits: Visit[] }) {
  const { t, lang } = useProduct();
  const { removedJobs, notes } = useSession();
  const [query, setQuery] = useState("");
  const [day, setDay] = useState("");
  const [office, setOffice] = useState("");
  const [kind, setKind] = useState("");
  const issues = {
    already_done: t("Retour à vérifier", "Possible repeat"),
    double_booked: t("Conflit horaire", "Double booking"),
    part_missing: t("Pièce manquante", "Missing part"),
    part_on_shelf: t("Pièce disponible", "Part in stock"),
    contract_expired: t("Contrat expiré", "Expired contract"),
  };
  const kinds = {
    depannage: t("Dépannage", "Repair"),
    revisite: t("Retour", "Return visit"),
    preventive: t("Entretien", "Maintenance"),
  };
  const active = visits
    .filter((v) => !removedJobs.includes(v.id))
    .map((v) => ({
      ...v,
      checks: v.checks.filter(
        (c) =>
          !c.conflicts || c.conflicts.some((id) => !removedJobs.includes(id)),
      ),
    }));
  const days = [...new Set(visits.map((v) => v.date))].sort();
  const filtered = active.filter(
    (v) =>
      (!office || branch(v.agency) === office) &&
      normalize(
        [
          v.id,
          v.client,
          v.city,
          v.technician,
          v.agency,
          v.equipment,
          branch(v.agency),
        ].join(" "),
      ).includes(normalize(query)),
  );
  const matches = (v: Visit) =>
    !kind ||
    (kind === "flagged"
      ? v.checks.length > 0
      : kind === "notes"
        ? !!notes[v.id]
        : v.checks.some((c) => c.kind === kind));
  const shown = filtered.filter((v) => (!day || v.date === day) && matches(v));
  function reset() {
    setDay("");
    setQuery("");
    setOffice("");
    setKind("");
  }
  return (
    <main className="product q-desk">
      <header className="p-heading p-between">
        <h1>
          {t("1–5 décembre", "1–5 December")}{" "}
          <span className="r-year">2026</span>
        </h1>
        <Filter
          value={query}
          set={setQuery}
          label={t(
            "Client, technicien ou ville",
            "Customer, technician or city",
          )}
        />
      </header>
      <section
        className="s-week"
        aria-label={t("Planning par jour", "Schedule by day")}
      >
        {days.map((d) => {
          const list = filtered.filter((v) => v.date === d && matches(v));
          const current = day === d;
          return (
            <button
              key={d}
              aria-pressed={current}
              onClick={() => setDay(current ? "" : d)}
            >
              <span>
                {new Date(d + "T12:00Z").toLocaleDateString(
                  lang === "fr" ? "fr-FR" : "en-GB",
                  { weekday: "short", day: "numeric", timeZone: "UTC" },
                )}
              </span>
              <svg viewBox="0 0 140 44" aria-hidden="true">
                {list.map((v, i) => (
                  <rect
                    key={v.id}
                    x={(i % 14) * 10}
                    y={Math.floor(i / 14) * 11}
                    width="7"
                    height="7"
                    fill={v.checks.length ? "var(--orange)" : "var(--muted)"}
                  />
                ))}
              </svg>
              <strong>{list.length}</strong>
            </button>
          );
        })}
      </section>
      <div className="s-tools p-between">
        <div className="p-row">
          <strong>
            {shown.length} {t("visites", "visits")}
          </strong>
          <span className="s-count">
            {shown.filter((v) => v.checks.length).length}{" "}
            {t("à vérifier", "to check")}
          </span>
        </div>
        <div className="p-row">
          <label>
            <Building2 size={16} />
            <select
              aria-label={t("Agence", "Branch")}
              value={office}
              onChange={(e) => setOffice(e.target.value)}
            >
              <option value="">
                {t("Toutes les agences", "Both branches")}
              </option>
              <option>Paris</option>
              <option>Lyon</option>
            </select>
            <ChevronDown size={15} />
          </label>
          <label>
            <SlidersHorizontal size={16} />
            <select
              aria-label={t("Motif", "Issue")}
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="">{t("Toutes les visites", "All visits")}</option>
              <option value="flagged">{t("À vérifier", "To check")}</option>
              {Object.entries(issues).map(([k, text]) => (
                <option key={k} value={k}>
                  {text}
                </option>
              ))}
              <option value="notes">
                {t("Avec note", "With field notes")}
              </option>
            </select>
            <ChevronDown size={15} />
          </label>
        </div>
      </div>
      <div className="fil-card r-sheet">
        {shown.map((v) => {
          const issue = v.checks.find((c) => c.kind === kind) ?? v.checks[0];
          return (
            <Link
              prefetch={false}
              key={v.id}
              className="s-row"
              href={"/case/" + encodeURIComponent(v.id)}
            >
              <span>
                <strong>{v.client}</strong>
                <small>
                  {v.city ?? branch(v.agency)} · {kinds[v.kind]}
                </small>
              </span>
              <span>
                {new Date(v.date + "T12:00Z").toLocaleDateString(
                  lang === "fr" ? "fr-FR" : "en-GB",
                  {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                    timeZone: "UTC",
                  },
                )}
                <small>{v.slot}</small>
              </span>
              <span>
                {v.technician}
                <small>{v.agency}</small>
              </span>
              <span className="s-issue" data-level={issue?.severity}>
                {notes[v.id] && (
                  <Mic size={16} aria-label={t("Note terrain", "Field note")} />
                )}
                {issue
                  ? issues[issue.kind] +
                    (v.checks.length > 1 ? " +" + (v.checks.length - 1) : "")
                  : t("Prévu", "Scheduled")}
              </span>
              <ChevronRight size={16} />
            </Link>
          );
        })}
        {!shown.length && (
          <div className="p-empty">
            <button className="p-link" onClick={reset}>
              {t(
                "Aucune visite. Effacer les filtres",
                "No visits. Clear all filters",
              )}
            </button>
          </div>
        )}
      </div>
    </main>
  );
}
