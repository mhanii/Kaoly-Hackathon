"use client";

import { useRef, useState, type ReactNode } from "react";
import { motion, useScroll, useTransform } from "motion/react";
import Link from "next/link";
import { useProduct, useRuleRefresh } from "@/components/product/common";
import { PixelIcon } from "@/components/brand/Icons";
import { ArrowRight, ArrowUpRight, Check, ChevronRight, X } from "lucide-react";
import type { QueueCase, QueueGroup, QueueId } from "@/lib/types";
import { useSession, type Decision } from "@/lib/store";
import { useLang } from "@/components/ui";
import type { Preview } from "./dispute";
import { Email, Invoices } from "./Email";
import { Horse } from "@/components/brand/Horse";

type Totals = Pick<QueueGroup, "id" | "count" | "amount">;
function Lift({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);

  const { scrollYProgress } = useScroll({
    target: frame,
    offset: ["start end", "start 16%"],
  });
  const rotateX = useTransform(scrollYProgress, [0, 0.94], [28, 0]);
  const scale = useTransform(scrollYProgress, [0, 0.94], [0.84, 1]);
  const y = useTransform(scrollYProgress, [0, 0.92], [100, 0]);
  return (
    <div ref={frame} className="foyer-lift">
      <motion.div className="foyer-ticket" style={{ rotateX, scale, y }}>
        {children}
      </motion.div>
    </div>
  );
}

function BillingCase({
  item,
  product,
  preview,
}: {
  preview: Preview;
  item: QueueCase;
  product: ReturnType<typeof useProduct>;
}) {
  const { t, owner, eur, time } = product;
  const { decided, decide, journal } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { proposal: p } = item;
  const result = decided[p.id];
  const record = journal.find(
    (e) =>
      e.proposalId === p.id &&
      (e.action === "approved" || e.action === "rejected"),
  );
  const invoice = p.evidence[0];
  const contract = p.evidence.find((e) => e.file === "contrats_maintenance");
  const href = "/case/" + encodeURIComponent(item.id);
  async function act(action: Decision) {
    if (result || busy) return;
    setBusy(true);
    setError("");
    try {
      const entry = await decide(p, action, p.owner.name);
      if (entry.action.endsWith("blocked"))
        setError(
          t(
            "Décision bloquée. Rouvrez le dossier.",
            "Decision blocked. Reopen the case.",
          ),
        );
    } catch {
      setError(
        t(
          "Décision non enregistrée. Réessayez.",
          "Could not save the decision. Try again.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  const approved = result === "approve";
  const due = p.amountHt ?? 0;
  return (
    <Lift>
      <div className="ticket-header">
        <Link href="/queue?group=billing">
          Brévane <ChevronRight size={15} />{" "}
          {t("Facturation Lyon", "Lyon billing")}
        </Link>
        <Link href={href}>
          {t("Dossier complet", "Full case")} <ArrowUpRight size={16} />
        </Link>
      </div>
      <div className="ticket-investigation">
        <Email preview={preview} client={item.client} />
        <Invoices eur={eur} />
      </div>
      <div className="ticket-body">
        <div className="ticket-sources">
          <Link className="ticket-source" href={`${href}?investigate=0`}>
            <PixelIcon name="source" size={19} />
            <div>
              <span>
                {t("Facture EBP", "EBP invoice")} · <code>{invoice.rowId}</code>
                <ArrowUpRight size={15} />
              </span>
              <strong>
                {eur(due + (item.amount ?? 0))} {t("HT", "excl. VAT")}
              </strong>
            </div>
          </Link>
          <div className="ticket-source">
            <PixelIcon name="rule" size={19} />
            <div>
              <span>
                {t("Règle du contrat", "Contract rule")} · {contract?.quote}
              </span>
              <strong>
                {t(
                  "Déplacement, main-d’œuvre et pièces couverts.",
                  "Travel, labour and parts are covered.",
                )}
              </strong>
            </div>
          </div>
        </div>
        <div className="ticket-draft">
          <div className="ticket-agent">
            <Horse
              size={40}
              state={
                busy
                  ? "thinking"
                  : result
                    ? approved
                      ? "approved"
                      : "blocked"
                    : "found"
              }
            />
            {t("Contrôle facturation", "Billing guard")}{" "}
            <span>/ {t("Blocage proposé", "Draft invoice hold")}</span>
          </div>
          <div className="ticket-figure">
            <s>{eur(due + (item.amount ?? 0))}</s>
            <ArrowRight />
            <strong>{eur(due)}</strong>
          </div>
          <p>
            {t(
              "Montant estimé HT. Aucun avoir émis.",
              "Estimated before tax. No credit issued.",
            )}
          </p>
          <div className="ticket-decision" aria-live="polite">
            {result ? (
              <strong className={"ticket-stamp " + result}>
                {approved ? <Check /> : <X />}
                {approved ? t("Approuvé", "Approved") : t("Refusé", "Refused")}
              </strong>
            ) : (
              <>
                <span>
                  {t("Décision : ", "For approval · ")}
                  {owner(p.owner.name)}
                </span>
                <div>
                  <button
                    className="fil-btn primary"
                    disabled={busy}
                    onClick={() => act("approve")}
                  >
                    <Check size={16} />
                    {t("Valider le blocage", "Approve hold")}
                  </button>
                  <button
                    className="fil-btn secondary"
                    disabled={busy}
                    onClick={() => act("reject")}
                  >
                    {t("Refuser", "Refuse")}
                  </button>
                </div>
              </>
            )}
            {error && (
              <Link role="alert" href={href}>
                {error}
              </Link>
            )}
          </div>
        </div>
      </div>
      <Link
        className="ticket-log"
        href={record ? `/journal#${record.id}` : "/journal"}
      >
        <PixelIcon name="log" size={17} />
        {t("Journal", "Audit log")}
        <span>
          {record
            ? owner(record.actor) + " · " + time(record.at)
            : t("En attente de décision", "Awaiting a decision")}
        </span>
        <ArrowUpRight size={17} />
      </Link>
    </Lift>
  );
}

const order: QueueId[] = [
  "reminders",
  "billing",
  "renewals",
  "quotes",
  "dispatch",
];
export function Proof({
  groups,
  item,
  preview,
}: {
  groups: Totals[];
  item?: QueueCase;
  preview?: Preview;
}) {
  useRuleRefresh();
  const product = useProduct();
  const { t, eur } = product;
  const text = {
    reminders: [
      t("Impayés sans relance", "Overdue without reminders"),
      t("TTC", "incl. VAT"),
    ],
    billing: [
      t("Écarts de facturation à Lyon", "Lyon billing discrepancies"),
      t("HT sur deux ans", "excl. VAT over two years"),
    ],
    renewals: [
      t("Renouvellements à vérifier", "Renewals to review"),
      t("HT par an", "excl. VAT per year"),
    ],
    quotes: [
      t("Remplacements sans devis lié", "Replacement notes without quotes"),
      t("rapports", "reports"),
    ],
    dispatch: [
      t("Retours à confirmer", "Return visits to confirm"),
      t("visites", "visits"),
    ],
  };
  return (
    <>
      {item && preview ? (
        <section
          className="foyer-proof"
          id="proof"
          aria-label={t("Dossier Brévane", "Brévane case")}
        >
          <BillingCase
            key={item.proposal.signature}
            item={item}
            product={product}
            preview={preview}
          />
        </section>
      ) : (
        <NoProof />
      )}
      <section id="cases" className="foyer-ledger">
        <div className="foyer-cases foyer-width">
          <div>
            <h2>
              {t("Deux agences.", "Two branches.")}
              <br />
              {t("Cinq blocages.", "Five bottlenecks.")}
            </h2>
            <p>Brévane &nbsp; / &nbsp; Paris + Lyon</p>
          </div>
          <div>
            {order.map((id) => {
              const group = groups.find((g) => g.id === id);
              if (!group) return null;

              return (
                <Link
                  className="foyer-leak"
                  key={id}
                  href={"/queue?group=" + id}
                >
                  <span>{text[id][0]}</span>
                  <div>
                    <strong>
                      {group.amount !== null && id !== "dispatch"
                        ? eur(group.amount)
                        : group.count}
                    </strong>
                    <small>{text[id][1]}</small>
                  </div>
                  <ArrowUpRight size={20} />
                </Link>
              );
            })}
          </div>
        </div>
      </section>
    </>
  );
}

export function NoProof() {
  const { t } = useLang();
  return (
    <div className="foyer-proof" id="proof">
      <div className="foyer-ticket foyer-unavailable">
        <Horse state="blocked" size={60} />
        <p>
          {t(
            "Dossier indisponible pour le moment.",
            "Live case temporarily unavailable.",
          )}
        </p>
        <a href="/walkthrough.html" className="fil-btn primary">
          {t("Visite guidée", "Walkthrough")} <ArrowRight size={16} />
        </a>
      </div>
    </div>
  );
}
