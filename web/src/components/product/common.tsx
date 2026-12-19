"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { ShieldCheck, X, Search } from "lucide-react";
import { useLang } from "@/components/ui";
import { AGENTS, type AgentId } from "@/components/desk/agents";
import type { Agency, QueueId } from "@/lib/types";
import "./product.css";
export type T = ReturnType<typeof useLang>["t"];
export function useRuleRefresh() {
  const router = useRouter();
  useEffect(() => {
    const update = () => router.refresh();
    window.addEventListener("lefil-brain", update);
    return () => window.removeEventListener("lefil-brain", update);
  }, [router]);
}
export function useProduct() {
  const { t } = useLang();
  const lang = "en" as ReturnType<typeof useLang>["lang"];
  const router = useRouter();
  const locale = "en-GB";
  const eur = (n: number, round = false) =>
    n.toLocaleString(locale, {
      style: "currency",
      currency: "EUR",
      ...(round
        ? { maximumFractionDigits: 0, minimumFractionDigits: 0 }
        : {}),
    });
  const date = (iso: string, year = false) =>
    new Date(iso.slice(0, 10) + "T12:00:00Z").toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      year: year ? "numeric" : undefined,
      timeZone: "UTC",
    });
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString(locale, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZone: "Europe/Paris",
    });
  const name = (id: QueueId) =>
    ({
      dispatch: t("Retours à vérifier", "Repeat visits"),
      billing: t("Facturation Lyon", "Lyon billing"),
      quotes: t("Devis oubliés", "Missed quotes"),
      renewals: t("Renouvellements", "Renewals"),
      reminders: t("Impayés", "Overdue invoices"),
    })[id];
  const agent = (id: AgentId) => t(AGENTS[id].nameFr, AGENTS[id].nameEn);
  const owner = (s: string | null) =>
    s === null
      ? t("Hors file", "Outside queue")
      : s
          .replace(
            "Planning Île-de-France",
            t("Planning Paris", "Paris dispatch"),
          )
          .replace("Planning Lyon", t("Planning Lyon", "Lyon dispatch"))
          .replace("Magasin de ", t("Magasin de ", "Warehouse · "))
          .replace(
            "Administration des ventes",
            t("Administration des ventes", "Paris sales"),
          )
          .replace("Commercial Lyon", t("Commercial Lyon", "Lyon sales"))
          .replace(
            "Facturation Île-de-France",
            t("Facturation Paris", "Paris accounting"),
          )
          .replace(
            "Comptabilité agence Lyon",
            t("Comptabilité Lyon", "Lyon accounting"),
          )
          .replace("Achats", t("Achats", "Purchasing"))
          .replace("Règles", t("Règles", "Rules"))
          .replace("Technicien", t("Technicien", "Technician"))
          .replace("Brain keeper", t("Gardien des règles", "Brain keeper"))
          .replace("Service client", t("Service client", "Customer care"))
          .replace("accounting", t("· comptabilité", "accounting"))
          .replace("contracts", t("· contrats", "contracts"))
          .replace("sales", t("· ventes", "sales"))
          .replace("CFO", t("DAF", "CFO"))
          .replace("Management", t("Direction", "Management"));
  return { t, lang, eur, date, time, name, agent, owner, router };
}
export const branch = (s: Agency) => (s === "Vénissieux" ? "Lyon" : "Paris");
export const normalize = (val: string) =>
  val
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
export function Agent({ id }: { id: AgentId }) {
  const { t } = useLang();
  const a = AGENTS[id];
  const ref = useRef<HTMLDialogElement>(null);
  const label = t(a.nameFr, a.nameEn);
  return (
    <>
      <button
        className="p-link"
        onClick={() => ref.current?.showModal()}
        aria-haspopup="dialog"
      >
        <ShieldCheck size={17} />
        {label}
      </button>
      <dialog
        aria-label={label}
        className="p-dialog"
        ref={ref}
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.close();
        }}
      >
        <div>
          <div className="p-between">
            <h2>{label}</h2>
            <button
              className="p-icon"
              aria-label={t("Fermer", "Close")}
              onClick={() => ref.current?.close()}
            >
              <X />
            </button>
          </div>
          <dl>
            {[
              ["READS", t(a.mayReadFr, a.mayReadEn)],
              ["CHECKS", {dispatch: "Repeat jobs and part availability", billing: "Contract coverage and charges", reminders: "Payment history and overdue dates", renewals: "Expiry and renewal history", quotes: "Replacement advice and existing quotes", brain: "Rule changes and their impact"}[id]],
              ["DRAFTS", t(a.mayDraftFr, a.mayDraftEn)],
              ["NEVER DOES", t(a.canNeverFr, a.canNeverEn)],
            ].map(([key, value]) => (
              <div key={key}>
                <dt>{key}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </dialog>
    </>
  );
}
export function Filter({
  value,
  set,
  label,
}: {
  value: string;
  set: (s: string) => void;
  label: string;
}) {
  return (
    <label className="p-filter">
      <Search size={17} />
      <input
        type="search"
        value={value}
        placeholder={label}
        aria-label={label}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
