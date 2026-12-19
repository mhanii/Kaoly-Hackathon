"use client";
import Link from "next/link";
import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  LockKeyhole,
  UserRound,
  ShieldCheck,
  History,
} from "lucide-react";
import { PixelIcon } from "@/components/brand/Icons";
import { Button } from "@/components/ui";
import Horse from "@/components/brand/Horse";
import { useSession, type Decision } from "@/lib/store";
import type { Proposal, QueueCase, Thread, Evidence } from "@/lib/types";
import type { Settings } from "@/lib/settings";
import { agentForProposalKind } from "@/components/desk/agents";
import { Agent, branch, useProduct, useRuleRefresh, type T } from "./common";
import { equipment, part, fieldRule } from "./language";
import { OdooDraftButton } from "./OdooDraftButton";
import "./BrainQueue.css";
import "./case.css";

type Props = {
  investigable?: boolean;
  thread: Thread | null;
  item?: QueueCase;
  conflicts: { id: string; client: string }[];
  initial: Proposal[];
  next: { id: string; pid: string }[];
  settings: Settings;
};
function title(p: Proposal, t: T) {
  return t(
    p.title,
    {
      cancel_visit: "Cancel the return visit",
      customer_message: "Customer message",
      draft_quote: "Replacement quote",
      block_invoice: "Hold the invoice",
      draft_invoice: "Invoice draft",
      close_job: "Close the job",
      warranty_claim: "Warranty claim",
      order_part: "Prepare part request",
    }[p.kind],
  );
}
function source(e: Evidence, t: T) {
  if (e.file.startsWith("factures")) return t("Facture", "Invoice");
  if (e.file.startsWith("interventions"))
    return t("Intervention", "Service report");
  return (
    (
      {
        contrats_maintenance: t("Contrat", "Contract"),
        parc_equipements: t("Équipement", "Equipment"),
        "note du technicien": t("Note terrain", "Field note"),
        catalogue_pieces: t("Catalogue", "Parts catalogue"),
        stock_magasins: t("Stock", "Inventory"),
      } as Record<string, string>
    )[e.file] ?? e.file
  );
}
function Proof({
  p,
  item,
  thread,
  cancelled,
}: {
  cancelled: boolean;
  p: Proposal;
  item?: QueueCase;
  thread: Thread | null;
}) {
  const { t, date, eur } = useProduct();
  const rows = p.evidence;
  const dispatch = p.kind === "cancel_visit";
  return (
    <details className="c-proof">
      <summary>
        <span className="p-link">
          <PixelIcon name="source" />
          {rows.length}{" "}
          {rows.length === 1
            ? t("ligne source", "source row")
            : t("lignes sources", "source rows")}
          <ChevronDown size={15} />
        </span>
        {dispatch ? (
          <span
            className="c-timeline"
            style={{
              gridTemplateColumns: "repeat(" + (rows.length + 1) + ",1fr)",
            }}
          >
            {rows.map((e, i) => (
              <span key={e.rowId}>
                <small>{e.date && date(e.date)}</small>
                <strong>
                  {
                    [
                      t("Pièce manquante", "Part missing"),
                      t("Pièce posée", "Part fitted"),
                      t(
                        e.quote,
                        e.quote
                          .replace("Facturé ", "Billed €")
                          .replace(" € HT", "")
                          .replace(",", "."),
                      ),
                    ][i]
                  }
                </strong>
              </span>
            ))}
            <span>
              <small>{date(thread!.job.date)}</small>
              <strong>
                {cancelled
                  ? t("Retour annulé", "Visit cancelled")
                  : t("Retour prévu", "Return booked")}
              </strong>
            </span>
          </span>
        ) : (
          <span className="c-excerpt">
            {item?.groupId === "billing" ? (
              <>
                {source(rows[0], t)} · {eur(p.amountHt! + item.amount!)}{" "}
                {t("HT", "excl. VAT")} · {rows[3].quote}
              </>
            ) : item?.groupId === "reminders" ? (
              <>
                {eur(item.amount!)}{" "}
                {t("TTC · 0 relance", "incl. VAT · 0 reminders")}
              </>
            ) : item?.groupId === "renewals" ? (
              <>
                {rows[0].quote.split(" · ")[0]} · {eur(item.amount!)}{" "}
                {t("HT / an", "per year excl. VAT")}
              </>
            ) : (
              <>“{rows[0]?.quote}”</>
            )}
          </span>
        )}
      </summary>
      <div>
        <small>Translated from the source</small>
        {rows.map((e, i) => (
          <div className="c-source" key={i}>
            <strong>
              {source(e, t)} {e.date && date(e.date, true)}
            </strong>
            <code>
              {e.file} / {e.rowId}
            </code>
            <p>{e.quote}</p>
          </div>
        ))}
      </div>
    </details>
  );
}
function explanation(
  p: Proposal,
  item: QueueCase | undefined,
  s: Settings,
  t: T,
) {
  if (p.rule.id === "R-RETOUR-FAIT")
    return t(
      "Même pièce posée, panne signalée résolue. Confirmer avec le client avant d’annuler.",
      "Same part fitted, fault marked resolved. Confirm with the customer before cancelling.",
    );
  if (item?.groupId === "billing") {
    const plan = p.evidence.find(
      (e) => e.file === "contrats_maintenance",
    )?.quote;
    if (plan === "Premium")
      return t(
        "Premium couvre le déplacement, la main-d’œuvre et les pièces.",
        "Premium covers travel, labour and parts.",
      );
    if (plan === "Comfort" || plan === "Confort")
      return t(
        "Confort couvre le déplacement et la main-d’œuvre. Vérifier les pièces.",
        "Comfort covers travel and labour. Check the parts charge.",
      );
    return t(
      "Essentiel couvre le déplacement et la main-d’œuvre au retour.",
      "Essential covers travel and labour on return visits.",
    );
  }
  if (item?.groupId === "renewals")
    return t(
      "Fin estimée dans les " +
        s.renewalDays +
        " jours, sans courriel de renouvellement trouvé. Vérifier la date.",
      "Estimated expiry within " +
        s.renewalDays +
        " days. No renewal email found. Verify the end date.",
    );
  if (item?.groupId === "quotes")
    return t(
      "Remplacement conseillé sans devis associé. Le commercial fixe le prix.",
      "Replacement recommended, no quote linked. Sales sets the price.",
    );
  if (item?.groupId === "reminders")
    return t(
      "Aucune relance enregistrée. Vérifier le solde et le client après " +
        s.reminderDays +
        " j de retard.",
      "No reminders recorded. Verify customer and balance once overdue by " +
        s.reminderDays +
        (s.reminderDays === 1 ? " day." : " days."),
    );
  return t(p.rule.text, fieldRule(p));
}
function DecisionSlip({
  p,
  item,
  thread,
  settings,
  next,
}: Omit<Props, "initial" | "conflicts"> & { p: Proposal }) {
  const { t, eur, date, time, owner, router } = useProduct();
  const { decided, decide, journal } = useSession();
  const [invoice, setInvoice] = useState<string>();
  const [pending, setPending] = useState<Decision | null>(null);
  const [error, setError] = useState("");
  const done = decided[p.id];
  const approved = done === "approve";
  const entry = journal.find(
    (e) =>
      e.proposalId === p.id &&
      (e.action === "approved" || e.action === "rejected"),
  );
  const cancel = p.kind === "cancel_visit";
  const billing = item?.groupId === "billing";
  const stockBlock = p.rule.id === "R-PIECE-ABSENTE";
  const blocked = cancel || p.kind === "block_invoice" || stockBlock;
  const ruleTitle = stockBlock
    ? t("Retour bloqué", "Dispatch blocked")
    : cancel
      ? done
        ? t("Risque de doublon", "Possible repeat")
        : t("Retour bloqué", "Dispatch blocked")
      : blocked
        ? t("Facturation bloquée", "Billing blocked")
        : t("Règle appliquée", "Rule matched");
  const remaining = next.find((c) => !decided[c.pid]);
  const agent =
    item?.groupId ??
    (p.kind === "customer_message" && p.rule.id !== "R-CONTRAT-ECHU"
      ? "dispatch"
      : agentForProposalKind(p.kind).id);
  async function act(d: Decision) {
    if (pending || done) return;
    setError("");
    setPending(d);
    try {
      const entry = await decide(p, d, p.owner.name);
      if (entry.invoice) setInvoice(entry.invoice);
      if (entry.action === "invalid_blocked") {
        setError(
          t(
            "Proposition obsolète. Vérifiez les règles ou relisez la note.",
            "Outdated draft. Review the rules or read the note again.",
          ),
        );
        router.refresh();
      }
      if (entry.action === "duplicate_blocked")
        setError(
          t("Décision déjà enregistrée.", "A decision was already recorded."),
        );
    } catch {
      setError(
        t(
          "Décision non enregistrée. Réessayez.",
          "Could not save your decision. Try again.",
        ),
      );
    } finally {
      setPending(null);
    }
  }
  const action = cancel
    ? t("Valider l’annulation", "Approve cancellation")
    : billing
      ? t("Valider le blocage", "Approve hold")
      : t("Approuver", "Approve draft");
  return (
    <article className="c-slip fil-card" data-done={done} aria-busy={!!pending}>
      <Proof p={p} item={item} thread={thread} cancelled={approved && cancel} />
      <div className="c-rule" data-block={blocked}>
        <div className="c-rule-title">
          {blocked ? <LockKeyhole size={17} /> : <ShieldCheck size={17} />}{" "}
          {ruleTitle}
        </div>
        <p>{explanation(p, item, settings, t)}</p>
      </div>
      <div className="c-draft">
        <Horse
          size={72}
          state={
            approved
              ? "approved"
              : pending
                ? "thinking"
                : blocked
                  ? "blocked"
                  : "found"
          }
        />
        <div>
          <div className="p-row c-prepared">
            <span>{t("Proposition de", "Draft by")}</span> <Agent id={agent} />
          </div>
          <h2>
            {cancel
              ? t("Annuler le retour du ", "Cancel the ") +
                date(thread!.job.date) +
                t("", " return visit")
              : billing
                ? t("Suspendre et vérifier l’écart", "Hold for contract review")
                : item
                  ? t(
                      {
                        quotes: "Devis de remplacement",
                        renewals: "Lettre de renouvellement",
                        reminders: "Relance de paiement",
                        dispatch: "Confirmation client",
                        billing: "",
                      }[item.groupId],
                      item.title,
                    )
                  : title(p, t)}
          </h2>
          {cancel && (
            <p>
              {thread!.job.part &&
                t(thread!.job.part.label, part(thread!.job.part.label))}{" "}
              · {thread!.job.slot}
            </p>
          )}
          {billing && (
            <>
              <div className="c-amount">
                <del>{eur(item.amount! + p.amountHt!)}</del>
                <ArrowRight size={22} />
                <strong>{eur(p.amountHt!)}</strong>
              </div>
              <small>
                {t("Écart estimé HT : ", "Estimated difference excl. VAT: ")}
                {eur(item.amount!)} ·{" "}
                {t("Aucun avoir émis", "No credit issued")}
              </small>
            </>
          )}
          {!item && !cancel && (
            <p>
              {(stockBlock || p.rule.id === "R-PIECE-EN-STOCK") &&
              thread?.job.part
                ? t(
                    p.why,
                    part(thread.job.part.label) + " · " + thread.job.agency,
                  )
                : p.why}
            </p>
          )}
          {p.message && <blockquote lang="en">{p.message}</blockquote>}
          {p.lines?.map((line, i) => (
            <div className="p-between c-price" key={i}>
              <span>
                {line.label}
                <small>{line.coveredBy}</small>
              </span>
              <strong>{eur(line.totalHt)}</strong>
            </div>
          ))}
          {!item && p.amountHt !== undefined && (
            <strong>
              {eur(p.amountHt)} {t("HT", "excl. VAT")}
            </strong>
          )}
        </div>
      </div>
      <footer aria-live="polite">
        {done ? (
          <div className="p-between c-receipt">
            <div>
              <strong>
                <PixelIcon name={approved ? "approve" : "refuse"} size={18} />
                {approved
                  ? t("Approuvé", "Approved")
                  : t("Refusé", "Refused")}{" "}
                · {owner(entry?.actor ?? p.owner.name)}
              </strong>
              <small>
                {entry && time(entry.at)} · {p.rule.id} · {p.evidence.map(e=>e.rowId).join(" · ")} ·{" "}
                {cancel
                  ? approved
                    ? t(
                        "Retiré du planning de démo",
                        "Removed from demo schedule",
                      )
                    : t("Retour maintenu", "Visit kept")
                  : t("Rien n’a été envoyé", "Nothing sent")}
              </small>
            </div>
            <div className="p-row">
              {invoice && (
                <a
                  href={"/api/invoices/" + invoice}
                  target="_blank"
                  rel="noreferrer"
                  className="p-link"
                >
                  {t("Projet · PDF", "Draft · PDF")}
                </a>
              )}
              <OdooDraftButton proposal={p} auditEntry={entry} />
              <Link className="p-link" href={"/journal#" + entry?.id}>
                <PixelIcon name="log" />
                {t("Journal", "Audit log")}
              </Link>
              {remaining && (
                <Link
                  className="fil-btn primary"
                  href={"/case/" + encodeURIComponent(remaining.id)}
                >
                  {t("Suivant", "Next case")}
                  <ArrowRight size={16} />
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="p-between c-decide">
              <div>
                <strong>
                  <UserRound size={17} />
                  {owner(p.owner.name)}
                </strong>
                <small>
                  {cancel
                    ? t(
                        "Après confirmation du client",
                        "After customer confirmation",
                      )
                    : t(
                        "Décision au journal · aucun envoi",
                        "Logged on review · nothing sent",
                      )}
                </small>
              </div>
              <div className="p-row">
                <Button
                  variant="secondary"
                  disabled={!!pending}
                  onClick={() => act("reject")}
                >
                  {t("Refuser", "Refuse")}
                </Button>
                <Button disabled={!!pending} onClick={() => act("approve")}>
                  <Check size={17} />
                  {pending === "approve"
                    ? t("Validation…", "Approving…")
                    : action}
                </Button>
              </div>
            </div>
            {error && <p role="alert">{error}</p>}
          </>
        )}
      </footer>
    </article>
  );
}
export default function Case({
  investigable,
  thread,
  item,
  initial,
  next,
  settings,
  conflicts,
}: Props) {
  const { t, name, date } = useProduct();
  useRuleRefresh();
  const { proposals, events, notes, removedJobs } = useSession();
  const collisions = conflicts.filter((c) => !removedJobs.includes(c.id));
  const job = thread?.job;
  const list = thread ? [...initial, ...(proposals[thread.id] ?? [])] : initial;
  const note = thread && notes[thread.id];
  if (!job && !item)
    return (
      <main className="product c-page p-empty">
        <h2>
          {t(
            "Hors file selon les règles actuelles",
            "Outside the queue under current rules",
          )}
        </h2>
        <Link className="p-link" href="/brain">
          {t("Voir les règles", "Review rules")}
        </Link>
      </main>
    );
  return (
    <main className="product c-page c-case">
      <div className="p-between">
        <Link
          className="p-link"
          href={item ? "/queue?group=" + item.groupId : "/planning"}
        >
          <ArrowLeft size={16} />
          {item ? name(item.groupId) : t("Planning", "Schedule")}
        </Link>
        {job && (
          <Link
            className="p-link"
            href={"/technicien?job=" + encodeURIComponent(job.id)}
          >
            <PixelIcon name="voice" />
            {t("Note vocale", "Add a voice note")}
          </Link>
        )}
      </div>
      <header className="c-heading">
        <h1>{item?.client ?? job?.client.name}</h1>
        <p>
          {branch((item ?? job)!.agency)} ·{" "}
          {job?.equipment
            ? t(job.equipment.label, equipment(job.equipment.label)) + " · "
            : ""}
          {item?.groupId === "renewals"
            ? t("Fin estimée le ", "Estimated end ")
            : item?.groupId === "reminders"
              ? t("Échéance le ", "Due ")
              : ""}
          {date((item ?? job)!.date, true)}
          {job ? " · " + job.slot : ""}
        </p>
      </header>
      {investigable && (
        <Link
          className="p-link c-investigate"
          href={`/case/${encodeURIComponent((job ?? item)!.id)}?investigate=1`}
        >
          <PixelIcon name="source" />
          {t("Enquêter avec Churro", "Investigate with Churro")}
          <ArrowRight size={16} />
        </Link>
      )}
      {job && !removedJobs.includes(job.id) && collisions.length > 0 && (
        <aside className="c-note">
          <strong>
            {job.technician.name} · {t("Conflit horaire", "Double booking")}
          </strong>
          <p>
            {t(
              "Autres visites sur le même créneau :",
              "Also booked at this time:",
            )}
          </p>
          {collisions.map((c) => (
            <Link
              className="p-link"
              key={c.id}
              href={"/case/" + encodeURIComponent(c.id)}
            >
              {c.client}
              <ArrowRight size={16} />
            </Link>
          ))}
        </aside>
      )}
      {note && (
        <div className="c-note">
          <strong>
            {note.readBy === "ai"
              ? t("Note lue par IA", "AI note reader")
              : t("Lecture par règles", "Rules reader")}
          </strong>{" "}
          · {note.transcript}
          <p>{note.facts.missing.join(" ")}</p>
        </div>
      )}
      {list.map((p, i) => {
        const slip = (
          <DecisionSlip
            key={p.id}
            p={p}
            item={p.id === item?.proposal.id ? item : undefined}
            thread={thread}
            settings={settings}
            next={next}
          />
        );
        return !i ? (
          slip
        ) : (
          <details
            className="c-more"
            key={p.id}
            open={!!note?.proposals.some((n) => n.id === p.id)}
          >
            <summary>
              <ChevronDown size={17} />
              {title(p, t)}
            </summary>
            {slip}
          </details>
        );
      })}
      {!list.length && (
        <p className="p-empty">
          {t(
            "Aucune proposition. Ajoutez une note terrain.",
            "No draft yet. Add a field note for this visit.",
          )}
        </p>
      )}
      {thread && (
        <details className="c-more">
          <summary>
            <History size={17} />
            {t("Historique de l’intervention", "Visit history")}
          </summary>
          {[...thread.events, ...(events[thread.id] ?? [])].map((e) => (
            <div className="c-source" key={e.id}>
              <strong>
                {date(e.at, true)} · {e.title}
              </strong>
              <p>{e.detail}</p>
            </div>
          ))}
        </details>
      )}
    </main>
  );
}
