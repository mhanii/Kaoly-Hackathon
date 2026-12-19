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

type Host = ReturnType<typeof useHostRoom>;
export function Fixes({
  result,
  host,
}: {
  result: InvestigateResultEvent;
  host: Host;
  customer: string;
}) {
  const { t } = useProduct();
  if (!result.proposals.length) return null;
  return (
    <section className="i-fixes">
      <h2>{t("À valider", "For your approval")}</h2>
      {result.proposals.map((p) => (
        <Fix key={p.id} p={p} host={host} />
      ))}
    </section>
  );
}
function Fix({ p, host }: { p: Proposal; host: Host }) {
  const { t, eur, owner } = useProduct();
  const { decided, decide, journal } = useSession();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [document, setDocument] = useState<ApprovedDocument>();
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
  async function deliver(release: Proposal) {
    setSending(true);
    setError("");
    try {
      const response = await host.reply(release, p.owner.name);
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
      const entry = await decide(p, decision, p.owner.name);
      if (entry.action === "approved" && entry.document) {
        setDocument(entry.document);
        if (wantsReply) await deliver(entry.document.release);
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
        e instanceof Error && e.message.startsWith("Document bloqué")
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
          {eur(p.amountHt)} <small>{t("HT", "before tax")}</small>
        </strong>
      )}
      {p.message && (
        <blockquote lang="fr">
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
                    ? t("Approuvé", "Approved")
                    : t("Refusé", "Refused")}{" "}
                  · {owner(log?.actor ?? p.owner.name)}
                </strong>
                {p.message && (
                  <small>
                    {sending
                      ? t("Envoi…", "Sending…")
                      : sent
                        ? t("Remis au téléphone", "Delivered to phone")
                        : t("Aucun envoi", "Not sent")}
                  </small>
                )}
              </div>
            </div>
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
      {document && wantsReply && !sent && !sending && (
        <Button onClick={() => deliver(document.release)}>
          <Send size={15} />
          {t("Envoyer au téléphone", "Send to phone")}
        </Button>
      )}
    </article>
  );
}
