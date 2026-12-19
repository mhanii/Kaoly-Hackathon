"use client";

import { useRef, useState } from "react";
import { useInView } from "motion/react";
import { Mail, ShieldCheck, ChevronDown } from "lucide-react";
import { useLang } from "@/components/ui";
import { Scramble } from "@/components/product/Scramble";
import { dispute, type Preview } from "./dispute";

export function Email({
  client,
  preview,
}: {
  client: string;
  preview: Preview;
}) {
  const { t, lang } = useLang();
  const [original, setOriginal] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [settled, setSettled] = useState(false);
  const sender = useRef<HTMLDivElement>(null);
  const visible = useInView(sender, { amount: 0.85, once: true });
  const french = original || lang === "fr";
  return (
    <div className="ticket-mail">
      <div className="ticket-mail-meta">
        <Mail size={17} />
        <time dateTime={dispute.date + "+01:00"} title={dispute.id}>
          {t("1 déc. 2026", "1 Dec 2026")} · {dispute.date.slice(11, 16)}
        </time>
        {lang === "en" && (
          <button onClick={() => setOriginal(!original)}>
            {original ? "Translate" : "View original"}
          </button>
        )}
      </div>
      <blockquote lang={french ? "fr" : "en"}>
        {french ? (
          <>
            «&nbsp;<mark>Encore</mark>
            {dispute.body.slice("Encore".length)}&nbsp;»
          </>
        ) : (
          <>
            “You charged us for travel <mark>again</mark>. We have a contract.
            Please correct the invoice.”
          </>
        )}
      </blockquote>
      <div className="ticket-sender" ref={sender}>
        <div>
          {visible && !reveal && preview.count > 0 ? (
            <Scramble
              parts={[{ from: client, to: preview.sender }]}
              skip={settled}
              onDone={() => setSettled(true)}
            />
          ) : (
            client
          )}
        </div>
        {preview.count > 0 && (
          <button
            onClick={() => {
              if (!settled) setSettled(true);
              else setReveal(!reveal);
            }}
          >
            <ShieldCheck size={16} />
            {!settled
              ? t("Passer", "Skip")
              : reveal
                ? t("Masquer", "Mask name")
                : t("Afficher", "Show name")}
          </button>
        )}
      </div>
    </div>
  );
}

export function Invoices({ eur }: { eur: (amount: number) => string }) {
  const { t } = useLang();
  return (
    <div className="ticket-ledger">
      <h2>{t("Quatre factures à vérifier", "Four invoices to check")}</h2>
      <p>EBP · {t("TTC depuis mai 2025", "Incl. VAT since May 2025")}</p>
      {[false, true].map((paid) => {
        const rows = dispute.invoices.filter((r) => Boolean(r.paid) === paid);
        const total =
          rows.reduce((sum, row) => sum + Math.round(row.gross * 100), 0) / 100;
        return (
          <details key={String(paid)}>
            <summary>
              <span>
                {rows.length}{" "}
                {paid
                  ? t("déjà réglées", "already paid")
                  : t("non réglées", "still unpaid")}
                <small>
                  {paid
                    ? t("Vérifier le remboursement", "Review for a refund")
                    : t("Suspendre les relances", "Hold reminders")}
                </small>
              </span>
              <strong>{eur(total)}</strong>
              <ChevronDown size={17} />
            </summary>
            {rows.map((row) => (
              <div key={row.id}>
                <code>{row.id}</code>
                <span>{row.sheet}</span>
                <b>{eur(row.gross)}</b>
              </div>
            ))}
            {paid && (
              <p>
                {t(
                  "LY25-4997 : usage incorrect signalé. Le contrat ne précise pas si c’est exclu.",
                  "LY25-4997 mentions misuse. The contract doesn’t say whether it’s excluded.",
                )}
              </p>
            )}
          </details>
        );
      })}
    </div>
  );
}
