"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  motion,
  useReducedMotion,
  useScroll,
  useTransform,
} from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronRight,
  FileSpreadsheet,
  LockKeyhole,
  NotebookTabs,
  X,
} from "lucide-react";
import type { QueueCase, QueueGroup, QueueId } from "@/lib/types";
import { useSession, type Decision } from "@/lib/store";
import { useLang } from "@/components/ui";
import { Horse } from "@/components/brand/Horse";

type Totals = Pick<QueueGroup, "id" | "count" | "amount">;
const money = (n: number, lang: string) =>
  new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-IE", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: n % 1 === 0 ? 0 : 2,
  }).format(n);

function Lift({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const { scrollYProgress } = useScroll({
    target: frame,
    offset: ["start end", "center center"],
  });
  const rotateX = useTransform(scrollYProgress, [0, 0.94], [15, 0]);
  const scale = useTransform(scrollYProgress, [0, 0.94], [0.91, 1]);
  return (
    <div ref={frame} className="foyer-lift">
      <motion.div
        className="foyer-ticket"
        style={reduced ? undefined : { rotateX, scale }}
      >
        {children}
      </motion.div>
    </div>
  );
}

function BillingCase({ item }: { item: QueueCase }) {
  const { lang, t } = useLang();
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
      <div className="ticket-body">
        <div className="ticket-sources">
          <h2>{item.client}</h2>
          <div className="ticket-source">
            <FileSpreadsheet size={20} />
            <div>
              <span>
                {t("Facture EBP", "EBP invoice")} · <code>{invoice.rowId}</code>
              </span>
              <strong>
                {money(due + (item.amount ?? 0), lang)} {t("HT", "excl. VAT")}
              </strong>
            </div>
          </div>
          <div className="ticket-source">
            <LockKeyhole size={20} />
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
            <span>/ {t("Projet de correction", "Draft correction")}</span>
          </div>
          <div className="ticket-figure">
            <s>{money(due + (item.amount ?? 0), lang)}</s>
            <ArrowRight />
            <strong>{money(due, lang)}</strong>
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
                <span>{p.owner.name}</span>
                <div>
                  <button
                    className="fil-btn primary"
                    disabled={busy}
                    onClick={() => act("approve")}
                  >
                    <Check size={16} />
                    {t("Approuver", "Approve")}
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
      <Link className="ticket-log" href="/journal">
        <NotebookTabs size={18} />
        {t("Journal", "Audit log")}
        <span>
          {record
            ? record.actor +
              " · " +
              new Date(record.at).toLocaleTimeString(lang) +
              " · " +
              record.inputHash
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
}: {
  groups: Totals[];
  item?: QueueCase;
}) {
  const { lang, t } = useLang();
  const router = useRouter();
  useEffect(() => {
    const refresh = () => router.refresh();
    const onStorage = (e: StorageEvent) => {
      if (e.key === "lefil:brain:updated") refresh();
    };
    window.addEventListener("lefil-brain", refresh);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("lefil-brain", refresh);
      window.removeEventListener("storage", onStorage);
    };
  }, [router]);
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
      {item && (
        <section
          className="foyer-proof"
          id="proof"
          aria-label={t("Dossier Brévane", "Brévane case")}
        >
          <BillingCase key={item.proposal.signature} item={item} />
        </section>
      )}
      <section id="cases" className="foyer-cases foyer-width">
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
            const priced = group.amount !== null && id !== "dispatch";
            return (
              <Link className="foyer-leak" key={id} href={"/queue?group=" + id}>
                <span>{text[id][0]}</span>
                <div>
                  <strong>
                    {priced ? money(group.amount!, lang) : group.count}
                  </strong>
                  <small>{text[id][1]}</small>
                </div>
                <ArrowUpRight size={20} />
              </Link>
            );
          })}
        </div>
      </section>
    </>
  );
}

export function NoProof() {
  const { t } = useLang();
  return (
    <p className="foyer-width" id="proof">
      {t(
        "Dossiers indisponibles pour le moment.",
        "Live cases temporarily unavailable.",
      )}
    </p>
  );
}
