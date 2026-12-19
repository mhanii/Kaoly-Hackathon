"use client";
import Link from "next/link";
import { useState } from "react";
import { Check, ChevronDown, LockKeyhole, Send } from "lucide-react";
import { Button } from "@/components/ui";
import Horse from "@/components/brand/Horse";
import { useSession, type Decision } from "@/lib/store";
import type { useHostRoom } from "@/lib/channel/useHostRoom";
import type { InvestigateResultEvent, Proposal } from "@/lib/types";
import type { ApprovedDocument } from "@/lib/reply-document";
import { Scramble, fillParts } from "./Scramble";
import { replyTemplate } from "./template";
import { useProduct } from "./common";
import { OdooDraftButton } from "./OdooDraftButton";

type Host = ReturnType<typeof useHostRoom>;
export function Fixes({
  result,
  host,
}: {
  result: InvestigateResultEvent;
  host: Host;
}) {
  const { t } = useProduct();
  const [attachment, setAttachment] = useState<string>();
  if (!result.proposals.length) return null;
  const fixes = result.proposals.map((p) => (
    <Fix
      key={p.id}
      p={p}
      host={host}
      attachment={attachment}
      attach={setAttachment}
    />
  ));
  return (
    <section className="i-fixes">
      <h2>{t("À valider", "For your approval")}</h2>
      {fixes.slice(0, 3)}
      {fixes.length > 3 && (
        <details>
          <summary>
            {t("Autres propositions", "Other proposals")} · {fixes.length - 3}
          </summary>
          {fixes.slice(3)}
        </details>
      )}
    </section>
  );
}
function Fix({
  p,
  host,
  attachment,
  attach,
}: {
  p: Proposal;
  host: Host;
  attachment?: string;
  attach: (token: string) => void;
}) {
  const { t, eur, owner, date, time } = useProduct();
  const { decided, decide, journal } = useSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [document, setDocument] = useState<ApprovedDocument>();
  const [invoice, setInvoice] = useState<string>();
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [skip, setSkip] = useState(false);
  const [settled, setSettled] = useState(false);
  const done = decided[p.id];
  const log = journal.find(
    (e) =>
      e.proposalId === p.id &&
      (e.action === "approved" || e.action === "rejected"),
  );
  const wantsReply =
    !!host.room &&
    host.messages.some((m) => m.from === "customer") &&
    p.kind === "customer_message";
  async function deliver(delivery: string) {
    setSending(true);
    setError("");
    try {
      const response = await host.reply(delivery);
      if (!response.ok) throw Error();
      setSent(true);
    } catch {
      setError(
        t(
          "Réponse non remise au téléphone.",
          "Could not deliver to the phone.",
        ),
      );
    } finally {
      setSending(false);
    }
  }
  async function act(decision: Decision) {
    if (pending || done) return;
    setPending(true);
    setError("");
    try {
      const entry = await decide(
        p,
        decision,
        p.owner.name,
        decision === "approve" && wantsReply
          ? { room: host.room?.room, invoice: attachment }
          : undefined,
      );
      if (entry.invoice) {
        setInvoice(entry.invoice);
        attach(entry.invoice);
      }
      if (entry.action === "approved" && entry.document) {
        setDocument(entry.document);
        if (entry.document.delivery) await deliver(entry.document.delivery);
      } else if (entry.action !== "approved" && entry.action !== "rejected") {
        setError(
          t(
            "Décision bloquée. Vérifiez le journal.",
            "Decision blocked. Check the audit log.",
          ),
        );
      }
    } catch (e) {
      setError(
        e instanceof Error &&
          /^(Document blocked|Only |Your role|You cannot|Technicians can)/.test(
            e.message,
          )
          ? e.message
          : t(
              "Échec de la validation. Réessayez.",
              "Could not record this decision. Try again.",
            ),
      );
    } finally {
      setPending(false);
    }
  }
  const action = wantsReply
    ? t("Valider et envoyer au téléphone", "Approve & send to phone")
    : t("Valider", "Approve");
  return (
    <article data-decision={done} className="i-fix">
      <h3>{p.title}</h3>
      <p>{p.why}</p>
      {p.lines?.map((line, i) => (
        <div className="p-between i-line" key={i}>
          <span>
            {line.label}
            <small>{line.coveredBy}</small>
          </span>
          <strong>{eur(line.totalHt)}</strong>
        </div>
      ))}
      {p.amountHt !== undefined && (
        <strong className="i-money">
          {eur(p.amountHt)} <small>{t("HT", "excl. VAT")}</small>
        </strong>
      )}
      {p.message && (
        <blockquote lang="en">
          {document ? (
            <Scramble
              parts={fillParts(document.segments)}
              skip={skip}
              onDone={() => setSettled(true)}
            />
          ) : (
            replyTemplate(p)
              .split(/(\{\{[^{}]+\}\})/g)
              .map((s, i) => (i % 2 ? <mark key={i}>{s}</mark> : s))
          )}
        </blockquote>
      )}
      {document && !settled && (
        <button className="p-link" onClick={() => setSkip(true)}>
          {t("Passer", "Skip")}
        </button>
      )}
      <details>
        <summary>
          <ChevronDown size={16} />
          {t("Règle et sources", "Rule and sources")}
        </summary>
        <p>{p.rule.text}</p>
        {p.evidence.map((row, i) => (
          <div className="i-link-row" key={i}>
            <code>
              {row.file} / {row.rowId}
            </code>
            <p>{row.quote}</p>
          </div>
        ))}
      </details>
      {invoice && (
        <a
          href={"/api/invoices/" + invoice}
          className="p-link"
          target="_blank"
          rel="noreferrer"
        >
          {p.kind === "block_invoice"
            ? t(
                "Ouvrir le projet d’avoir · PDF",
                "Open draft credit note · PDF",
              )
            : t("Open attached draft · PDF", "Open draft invoice · PDF")}
        </a>
      )}
      {!done && wantsReply && attachment && (
        <small>
          {t(
            "Document PDF joint à cette réponse.",
            "PDF attached to this reply.",
          )}
        </small>
      )}
      <footer aria-live="polite" className="p-between">
        {done ? (
          <>
            <div className="p-row">
              <Horse
                state={done === "approve" ? "approved" : "idle"}
                size={48}
              />
              <div>
                <strong>
                  {done === "approve"
                    ? t("Approved", "Approved")
                    : t("Rejected", "Refused")}{" "}
                  · {owner(log?.actor ?? p.owner.name)}
                </strong>
                {log && (
                  <small>
                    {date(log.at, true)} · {time(log.at)} · {p.rule.id} ·{" "}
                    {p.evidence.map((e) => e.rowId).join(" · ")}
                  </small>
                )}
                {p.message && (
                  <small>
                    {sending
                      ? t("Sending…", "Sending…")
                      : sent
                        ? t("Remis au téléphone", "Delivered to phone")
                        : t("Aucun envoi", "Not sent")}
                  </small>
                )}
              </div>
            </div>
            <OdooDraftButton proposal={p} auditEntry={log} />
            {log && (
              <Link href={"/journal#" + log.id} className="p-link">
                {t("Journal", "Audit log")}
              </Link>
            )}
          </>
        ) : (
          <>
            <strong>{owner(p.owner.name)}</strong>
            <div className="p-row">
              <Button
                variant="secondary"
                disabled={pending}
                onClick={() => act("reject")}
              >
                {t("Refuser", "Refuse")}
              </Button>
              <Button disabled={pending} onClick={() => act("approve")}>
                <Check size={17} />
                {action}
              </Button>
            </div>
          </>
        )}
      </footer>
      {error && (
        <p role="alert">
          <LockKeyhole size={16} />
          {error}
        </p>
      )}
      {document?.delivery && wantsReply && !sent && !sending && (
        <Button onClick={() => deliver(document.delivery!)}>
          <Send size={15} />
          {t("Send au téléphone", "Send to phone")}
        </Button>
      )}
    </article>
  );
}
