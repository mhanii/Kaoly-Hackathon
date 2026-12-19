"use client";
import { useRef } from "react";
import Link from "next/link";
import { Download, RotateCcw, ArrowRight } from "lucide-react";
import { useLang, Button, Badge, Card } from "@/components/ui";
import { useSession } from "@/lib/store";
import "@/components/desk/desk.css";
const ruleNames: Record<string, [string, string]> = {
  "R-RETOUR-FAIT": ["Retour déjà effectué", "Completed visit"],
  "R-PIECE-EN-STOCK": ["Pièce en stock", "Part in stock"],
  "R-PIECE-ABSENTE": ["Pièce manquante", "Missing part"],
  "R-CONTRAT-ECHU": ["Contrat expiré", "Expired contract"],
  "R-FACTURE-2026": ["Tarif 2026", "2026 rates"],
  "R-CONTRAT-COUVERTURE": ["Couverture du contrat", "Contract coverage"],
  "R-CLOTURE": ["Clôture", "Job closure"],
  "R-DEVIS-REMPLACEMENT": ["Devis de remplacement", "Replacement quote"],
  "R-COMMANDE-PIECE": ["Commande de pièce", "Part order"],
  "R-GARANTIE": ["Garantie", "Warranty"],
  "R-CLIENT-ABSENT": ["Client absent", "Customer absent"],
  "R-DOUBLON": ["Contrôle des doublons", "Duplicate check"],
};
const actions = {
  read: ["Lecture", "Reading"],
  proposed: ["Proposition", "Proposal"],
  approved: ["Approuvé", "Approved"],
  rejected: ["Refusé", "Rejected"],
  duplicate_blocked: ["Doublon bloqué", "Duplicate blocked"],
  invalid_blocked: ["Action bloquée", "Action blocked"],
};
export default function Journal({
  clients,
}: {
  clients: Record<string, string>;
}) {
  const { lang, t } = useLang(),
    { journal, reset } = useSession();
  const modal = useRef<HTMLDialogElement>(null);
  function download() {
    const href = URL.createObjectURL(
      new Blob([JSON.stringify(journal, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = href;
    a.download = "journal-le-fil.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  return (
    <main className="desk">
      <h1>{t("Journal des décisions", "Activity log")}</h1>
      <div className="journal-tools">
        <p>
          {t(
            "Lectures, propositions et décisions de cette session.",
            "Readings, proposals and decisions in this session.",
          )}
        </p>
        <Button variant="secondary" onClick={() => modal.current?.showModal()}>
          <RotateCcw size={16} />
          {t("Recommencer la démo", "Restart demo")}
        </Button>
        <Button disabled={!journal.length} onClick={download}>
          <Download size={16} />
          {t("Exporter", "Export")} JSON
        </Button>
      </div>
      <dialog className="fil-card" ref={modal}>
        <h2>{t("Recommencer la démo ?", "Restart demo?")}</h2>
        <p>
          {t(
            "Les notes et décisions seront effacées dans tous les onglets de ce navigateur.",
            "Notes and decisions will be cleared from all tabs in this browser.",
          )}
        </p>
        <div className="buttons">
          <Button variant="secondary" onClick={() => modal.current?.close()}>
            {t("Annuler", "Cancel")}
          </Button>
          <Button
            onClick={() => {
              reset();
              modal.current?.close();
            }}
          >
            {t("Recommencer", "Restart")}
          </Button>
        </div>
      </dialog>
      <Card className="roster">
        {!journal.length && (
          <div className="empty">
            <h2>{t("Aucune activité pour le moment", "No activity yet")}</h2>
            <p>
              {t(
                "Commencez par examiner une intervention.",
                "Start by reviewing a job.",
              )}
            </p>
            <Link className="fil-btn primary" href="/">
              {t("Voir le planning", "View schedule")}
              <ArrowRight size={17} />
            </Link>
          </div>
        )}
        {[...journal]
          .sort((a, b) => b.at.localeCompare(a.at))
          .map((e) => (
            <Link className="entry job" key={e.id} href={"/fil/" + e.threadId}>
              <div>
                <Badge
                  tone={
                    e.action.includes("blocked")
                      ? "block"
                      : e.action === "approved"
                        ? "success"
                        : e.action === "proposed"
                          ? "warn"
                          : "info"
                  }
                >
                  {actions[e.action][lang === "fr" ? 0 : 1]}
                </Badge>
                <small>{new Date(e.at).toLocaleString(lang)}</small>
              </div>
              <div>
                <strong>{e.summary}</strong>
                <small>
                  {[
                    e.actor,
                    e.model,
                    e.ruleId &&
                      (ruleNames[e.ruleId]?.[lang === "fr" ? 0 : 1] ??
                        e.ruleId),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </div>
              <div>
                <span>{clients[e.threadId]}</span>
                <small>
                  <code>{e.threadId}</code>
                </small>
              </div>
              <ArrowRight size={17} />
            </Link>
          ))}
      </Card>
    </main>
  );
}
