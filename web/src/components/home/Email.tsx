"use client";

import { useRef, useState } from "react";
import { useInView } from "motion/react";
import { Mail, ShieldCheck, ChevronDown } from "lucide-react";
import { Scramble } from "@/components/product/Scramble";
import { dispute, type Preview } from "./dispute";

export function Email({
  client,
  preview,
}: {
  client: string;
  preview: Preview;
}) {
  const [reveal, setReveal] = useState(false);
  const [settled, setSettled] = useState(false);
  const sender = useRef<HTMLDivElement>(null);
  const visible = useInView(sender, { amount: 0.85, once: true });
  return (
    <div className="ticket-mail">
      <div className="ticket-mail-meta">
        <Mail size={17} />
        <time dateTime={dispute.date + "+01:00"} title={dispute.id}>
          1 Dec 2026 · {dispute.date.slice(11, 16)}
        </time>
        <small>Translated from the source</small>
      </div>
      <blockquote>
        “You charged us for travel <mark>again</mark>. We have a contract.
        Please correct the invoice.”
      </blockquote>
      <div className="ticket-sender" ref={sender}>
        <div>
          {visible && !reveal && preview.count > 0 ? (
            <Scramble
              parts={[{ from: client, to: preview.token }]}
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
            {!settled ? "Skip" : reveal ? "Mask name" : "Show name"}
          </button>
        )}
      </div>
    </div>
  );
}

export function Invoices({ eur }: { eur: (amount: number) => string }) {
  return (
    <div className="ticket-ledger">
      <h2>Four invoices to check</h2>
      <p>EBP · Incl. VAT since May 2025</p>
      {[false, true].map((paid) => {
        const rows = dispute.invoices.filter((r) => Boolean(r.paid) === paid);
        const total =
          rows.reduce((sum, row) => sum + Math.round(row.gross * 100), 0) / 100;
        return (
          <details key={String(paid)}>
            <summary>
              <span>
                {rows.length} {paid ? "already paid" : "still unpaid"}
                <small>{paid ? "Review for a refund" : "Hold reminders"}</small>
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
                LY25-4997 mentions misuse. The contract doesn’t say whether it’s
                excluded.
              </p>
            )}
          </details>
        );
      })}
    </div>
  );
}
