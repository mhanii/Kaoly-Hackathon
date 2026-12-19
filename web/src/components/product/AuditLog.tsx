"use client";
import { useRef, useState, useEffect } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight, Download, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui";
import Horse from "@/components/brand/Horse";
import { PixelIcon, type PixelIconName } from "@/components/brand/Icons";
import { useSession } from "@/lib/store";
import type { AuditEntry } from "@/lib/types";
import { useProduct, type T } from "./common";
import "./BrainQueue.css";
import "./records.css";
const icon: Record<AuditEntry["action"], PixelIconName> = {
  approved: "approve",
  rejected: "refuse",
  duplicate_blocked: "rule",
  invalid_blocked: "rule",
  read: "voice",
  proposed: "source",
};
function summary(e: AuditEntry, t: T) {
  if (e.threadId === "brain")
    return t(
      e.summary
        .replace("Undo", "Annulation")
        .replace("Lyon disputes", "Litiges de Lyon")
        .replace("CFO approval", "Validation DAF")
        .replace("Reminder (days)", "Relance (jours)")
        .replace("Renewal (days)", "Renouvellement (jours)"),
      e.summary,
    );
  if (e.action === "read")
    return e.model ?? t("Lecture par règles", "Rules reader");
  if (e.action === "duplicate_blocked")
    return t("Doublon ignoré", "Duplicate ignored");
  if (e.action === "invalid_blocked")
    return t("Proposition invalide ou obsolète", "Invalid or outdated draft");
  const labels: Record<string, string> = {
    "R-RETOUR-FAIT": t("Retour déjà effectué", "Repeat visit"),
    "R-PIECE-EN-STOCK": t("Pièce en stock", "Local stock"),
    "R-PIECE-ABSENTE": t("Pièce manquante", "Missing part"),
    "R-CONTRAT-ECHU": t("Contrat expiré", "Expired contract"),
    "R-FACTURE-2026": t("Tarif 2026", "2026 rates"),
    "R-CONTRAT-COUVERTURE": t("Couverture du contrat", "Contract coverage"),
    "R-CLOTURE": t("Clôture", "Job closure"),
    "R-DEVIS-REMPLACEMENT": t("Devis de remplacement", "Replacement quote"),
    "R-COMMANDE-PIECE": t("Commande de pièce", "Part order"),
    "R-GARANTIE": t("Garantie", "Warranty"),
    "R-CLIENT-ABSENT": t("Client absent", "Customer absent"),
    "R-RENEW": t("Renouvellement", "Renewal letter"),
    "R-REMIND": t("Relance de paiement", "Payment reminder"),
  };
  if (e.ruleId === "R-RETOUR-FAIT")
    return /Cancel/i.test(e.summary)
      ? t("Annulation du retour", "Cancel return visit")
      : /Customer message|Notify|Reply/i.test(e.summary)
        ? t("Confirmation client", "Customer confirmation")
        : t("Blocage de facture", "Invoice hold");
  return labels[e.ruleId ?? ""] ?? e.summary;
}
export default function AuditLog({
  clients,
}: {
  clients: Record<string, string>;
}) {
  const { journal, reset } = useSession();
  const { t, owner, time, date } = useProduct();
  const ref = useRef<HTMLDialogElement>(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const action = {
    read: t("Lu", "Read"),
    proposed: t("Proposé", "Proposed"),
    approved: t("Approuvé", "Approved"),
    rejected: t("Refusé", "Refused"),
    duplicate_blocked: t("Doublon", "Duplicate"),
    invalid_blocked: t("Bloqué", "Blocked"),
  };
  useEffect(() => {
    // The client router uses pushState; Chrome does not update :target for it.
    const row = location.hash && document.getElementById(location.hash.slice(1));
    if (!row || !row.classList.contains("j-row")) return;
    row.setAttribute("aria-current", "location");
    row.scrollIntoView({ block: "center" });
    return () => row.removeAttribute("aria-current");
  }, [journal.length]);
  function download() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(journal, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "audit-log.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function restart() {
    setPending(true);
    setFailed(false);
    try {
      await reset();
      ref.current?.close();
    } catch {
      setFailed(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <main className="product q-desk">
      <header className="p-between p-heading">
        <h1>{t("Journal", "Audit log")}</h1>
        <div className="p-row">
          <Button variant="secondary" onClick={() => ref.current?.showModal()}>
            <RotateCcw size={16} />
            {t("Recommencer la démo", "Restart demo")}
          </Button>
          {journal.length > 0 && (
            <Button onClick={download}>
              <Download size={16} />
              {t("Exporter", "Export")} JSON
            </Button>
          )}
        </div>
      </header>
      <dialog ref={ref} className="p-dialog" aria-labelledby="reset-heading">
        <div>
          <h2 id="reset-heading">
            {t("Recommencer la démo ?", "Restart the demo?")}
          </h2>
          <p>
            {t(
              "Les décisions et les notes seront effacées et les règles réinitialisées dans tous les onglets de ce navigateur.",
              "This clears decisions and notes and restores the starting rules across all tabs in this browser.",
            )}
          </p>
          {failed && (
            <p role="alert">
              {t(
                "Réinitialisation impossible. Réessayez.",
                "Reset failed. Try again.",
              )}
            </p>
          )}
          <div className="p-row">
            <Button
              variant="secondary"
              disabled={pending}
              onClick={() => ref.current?.close()}
            >
              {t("Annuler", "Cancel")}
            </Button>
            <Button disabled={pending} onClick={restart}>
              {t("Recommencer", "Restart")}
            </Button>
          </div>
        </div>
      </dialog>
      {!journal.length ? (
        <section className="p-empty j-empty">
          <Horse size={116} />
          <h2>{t("Aucune activité pour le moment", "No activity yet")}</h2>
          <p>
            {t(
              "Les propositions et décisions de cette démo apparaîtront ici.",
              "This demo’s proposals and decisions will appear here.",
            )}
          </p>
          <Link className="fil-btn primary" href="/queue">
            {t("Voir les dossiers", "Review the queue")}
            <ArrowRight size={16} />
          </Link>
        </section>
      ) : (
        <>
          <p className="j-intro">
            {t("Cette session · heure de Paris", "This session · Paris time")}
          </p>
          <div className="fil-card r-sheet">
            {[...journal].reverse().map((e) => (
              <Link
                key={e.id}
                id={e.id}
                href={
                  e.threadId === "brain"
                    ? "/brain"
                    : "/case/" + encodeURIComponent(e.threadId)
                }
                prefetch={false}
                className="j-row"
              >
                <span data-action={e.action}>
                  <PixelIcon name={icon[e.action]} />
                  {action[e.action]}
                </span>
                <span>
                  <strong>
                    {e.threadId === "brain"
                      ? t("Cerveau de l’entreprise", "Company brain")
                      : (clients[e.threadId] ?? e.threadId)}
                  </strong>
                  <small>{summary(e, t)}{e.ruleId && ` · ${e.ruleId}`}</small>
                </span>
                <span>{owner(e.actor)}</span>
                <span>
                  {time(e.at)}
                  <small>{date(e.at, true)}</small>
                </span>
                <ChevronRight size={16} />
              </Link>
            ))}
          </div>
        </>
      )}
    </main>
  );
}
