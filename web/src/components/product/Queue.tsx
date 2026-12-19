"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ArrowRight, ChevronRight, Check, LockKeyhole } from "lucide-react";
import { AgentMark } from "@/components/brand/Icons";
import { Button } from "@/components/ui";
import { useSession } from "@/lib/store";
import type { QueueCase, QueueId } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import {
  useProduct,
  branch,
  normalize,
  useRuleRefresh,
  Filter,
  Agent,
} from "./common";
type Row = Pick<QueueCase, "id" | "client" | "agency" | "date" | "amount"> & {
  owner: string;
  pid: string;
};
type Group = { id: QueueId; amount: number | null; cases: Row[] };
export default function Queue({
  groups,
  settings,
}: {
  groups: Group[];
  settings: Settings;
}) {
  const { t, name, owner, date, eur, agent } = useProduct();
  const { decided } = useSession();
  useRuleRefresh();
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(25);
  const [history, setHistory] = useState(false);
  const q = useSearchParams();
  const selected = q.get("group") || q.get("agent");
  const current = groups.find((g) => g.id === selected) ?? groups[0];
  const { id, cases } = current;
  const shortNames = {
    dispatch: t("Retours", "Visits"),
    quotes: t("Devis", "Quotes"),
    billing: t("Factures", "Billing"),
    renewals: t("Contrats", "Renewals"),
    reminders: t("Impayés", "Overdue"),
  };
  const query = normalize(search);
  const rows = cases.filter(
    (c) =>
      !!decided[c.pid] === history &&
      (!query ||
        normalize(
          [
            c.client,
            c.id,
            c.owner,
            owner(c.owner),
            branch(c.agency),
            c.agency,
          ].join(" "),
        ).includes(query)),
  );
  const caption = {
    dispatch: t(
      "Réparation signalée comme terminée. Confirmer avant d’annuler.",
      "Repair appears complete. Confirm before cancelling.",
    ),
    quotes: t(
      "Remplacement recommandé sans devis lié. À chiffrer.",
      "Replacement recommended. No linked quote or price.",
    ),
    billing: t(
      "Écart estimé HT entre facture et contrat. À vérifier avant tout avoir.",
      "Estimated excess before tax. Check the contract before issuing credit.",
    ),
    renewals: t(
      "Fin estimée dans les " +
        settings.renewalDays +
        " jours. Aucun courriel de renouvellement trouvé.",
      "Estimated expiry within " +
        settings.renewalDays +
        " days. No renewal email found.",
    ),
    reminders: t(
      "Soldes TTC échus sans relance enregistrée.",
      "Past due, including tax. Zero reminders recorded.",
    ),
  }[id];
  const done = cases.filter((c) => decided[c.pid]).length;
  return (
    <main className="product">
      <header className="p-between p-heading">
        <h1>{t("À décider", "Decision queue")}</h1>
        <Filter
          value={search}
          set={setSearch}
          label={t(
            "Client, équipe ou référence",
            "Customer, team or reference",
          )}
        />
      </header>
      <div className="q-layout">
        <nav
          className="q-rail"
          aria-label={t("Types de dossiers", "Case groups")}
        >
          {groups.map((g) => {
            const count = g.cases.filter((c) => !decided[c.pid]).length;
            const unit = {
              dispatch: t("À confirmer", "Confirm first"),
              quotes: t("À chiffrer", "Unpriced"),
              billing: t("d’écart HT", "excess est."),
              renewals: t("par an HT", "annual"),
              reminders: t("dus TTC", "due"),
            }[g.id];
            return (
              <Link
                key={g.id}
                href={"/queue?group=" + g.id}
                prefetch={false}
                aria-label={
                  name(g.id) + " · " + count + t(" en attente", " pending")
                }
                aria-current={id === g.id ? "page" : undefined}
                scroll={false}
                onNavigate={(event) => {
                  // All five groups are already in the snapshot. Keep the URL shareable without re-signing it.
                  event.preventDefault();
                  if (g.id !== id)
                    window.history.pushState(null, "", "?group=" + g.id);
                  setLimit(25);
                  setSearch("");
                  setHistory(false);
                }}
              >
                <AgentMark agent={g.id} size={40} />{" "}
                <span className="q-short">{shortNames[g.id]}</span>
                <span>
                  <strong>{name(g.id)}</strong>
                  <small>
                    {g.amount == null || g.id === "dispatch"
                      ? null
                      : eur(g.amount, true)}{" "}
                    {unit}
                  </small>
                </span>
                <b aria-label={count + t(" en attente", " pending")}>{count}</b>
              </Link>
            );
          })}
        </nav>
        <section className="q-list fil-card">
          <header>
            <div className="p-between">
              <h2>{name(id)}</h2>
              <Agent id={id} />
            </div>
            <p>
              {current.amount !== null && id !== "dispatch" && (
                <strong className="q-short">
                  {eur(current.amount, true)} ·{" "}
                </strong>
              )}
              {caption}
            </p>
            {id === "billing" && (
              <Link href="/case/M033418" className="p-link">
                {t(
                  "Enquêter sur le courriel « Encore »",
                  "Investigate the “Encore” email",
                )}{" "}
                <ArrowRight size={16} />
              </Link>
            )}
          </header>
          {(history || done > 0) && (
            <button
              className="p-link q-mode"
              onClick={() => setHistory(!history)}
            >
              {history
                ? t("En attente", "Show pending")
                : t("Voir les décisions", "Show decisions") +
                  " (" +
                  done +
                  ")"}{" "}
              <ArrowRight size={16} />
            </button>
          )}
          <div className="q-line q-titles">
            <span>{t("Client", "Customer")}</span>
            <span>{t("Décideur", "Decision by")}</span>
            <span>
              {
                {
                  dispatch: t("Retour", "Visit"),
                  quotes: t("Rapport", "Report"),
                  billing: t("Facture", "Invoice"),
                  renewals: t("Fin estimée", "Est. end"),
                  reminders: t("Échéance", "Due date"),
                }[id]
              }
            </span>
            <span>
              {
                {
                  billing: t("Écart HT", "Est. excess"),
                  renewals: t("Annuel HT", "Annual fee"),
                  reminders: t("Solde TTC", "Balance"),
                  quotes: t("Tarif", "Pricing"),
                  dispatch: t("Statut", "Status"),
                }[id]
              }
            </span>
          </div>
          {rows.slice(0, limit).map((c) => (
            <Link
              className="q-line q-item"
              key={c.id}
              href={"/case/" + encodeURIComponent(c.id)}
              prefetch={false}
            >
              <span>
                <strong>{c.client}</strong>
                <small>
                  {branch(c.agency)} · {agent(id)}
                </small>
              </span>
              <span>{owner(c.owner)}</span>
              <span>{date(c.date, true)}</span>
              <span>
                {history ? (
                  <>
                    {decided[c.pid] === "approve" && <Check size={15} />}
                    {decided[c.pid] === "approve"
                      ? t("Approuvé", "Approved")
                      : t("Refusé", "Refused")}
                  </>
                ) : c.amount != null ? (
                  eur(c.amount)
                ) : id === "dispatch" ? (
                  <span className="p-block">
                    <LockKeyhole size={14} />
                    {t("Bloqué", "On hold")}
                  </span>
                ) : (
                  t("À chiffrer", "Unpriced")
                )}
              </span>
              <ChevronRight size={16} />
            </Link>
          ))}
          {!rows.length && (
            <div className="p-empty">
              {search ? (
                <button className="p-link" onClick={() => setSearch("")}>
                  {t(
                    "Aucun résultat. Effacer la recherche",
                    "No matches. Clear search",
                  )}
                </button>
              ) : history ? (
                t("Aucune décision.", "No decisions yet.")
              ) : (
                t("Aucun dossier en attente.", "Nothing waiting for review.")
              )}
            </div>
          )}
          {limit < rows.length && (
            <div className="p-empty">
              <Button variant="secondary" onClick={() => setLimit(limit + 25)}>
                {t("Voir plus", "Show more")} · {limit} / {rows.length}
              </Button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
