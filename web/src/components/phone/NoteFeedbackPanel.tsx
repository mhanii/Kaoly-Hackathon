"use client";

import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Cpu,
  HelpCircle,
  MessageSquareText,
  Package,
  Send,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { NoteResult } from "@/lib/types";
import { Badge, useLang } from "@/components/ui";
import { formatEur, formatOutcome, formatProposalKind } from "./sampleData";

type Props = {
  result: NoteResult;
  duplicateDetected?: boolean;
  busy?: boolean;
  onReplyMissing: (answer: string) => Promise<void> | void;
};

export function NoteFeedbackPanel({
  result,
  duplicateDetected = false,
  busy = false,
  onReplyMissing,
}: Props) {
  const { lang, t } = useLang();
  const reduced = useReducedMotion();
  const [replyText, setReplyText] = useState("");

  const outcome = formatOutcome(result.facts.outcome, t);
  const latencyLabel =
    result.ms >= 1000
      ? `${(result.ms / 1000).toFixed(1).replace(".", ",")} s`
      : `${Math.max(1, Math.round(result.ms))} ms`;

  const handleSendReply = async () => {
    const clean = replyText.trim();
    if (!clean || busy) return;
    await onReplyMissing(clean);
    setReplyText("");
  };

  return (
    <motion.div
      initial={reduced ? { opacity: 1 } : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-3"
    >
      {/* Duplicate guard notice */}
      {duplicateDetected && (
        <div
          role="status"
          className="rounded-2xl bg-[#ffedeb] border border-[#ad3024]/20 p-3.5 text-[13px] text-[#7c1f16] flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#ad3024]" />
          <div>
            <p className="font-semibold text-[#ad3024]">
              {t(
                "Note déjà reçue — doublon bloqué",
                "Duplicate note blocked",
              )}
            </p>
            <p className="mt-0.5 leading-snug">
              {t(
                "Cette même note a déjà été enregistrée sur ce dossier. Aucune deuxième action n'a été créée et l'essai est tracé au journal.",
                "This exact note was already recorded on this job. No duplicate action was created and the attempt was logged.",
              )}
            </p>
          </div>
        </div>
      )}

      {/* 1. Ce qui a été compris */}
      <section className="rounded-2xl bg-white border border-black/[0.08] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--ink)] flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-[var(--accent)]" />
            {t("Ce qui a été compris", "What was understood")}
          </h3>
          <Badge tone={outcome.tone}>{outcome.label}</Badge>
        </div>

        {/* Quoted transcript */}
        {result.transcript.trim() ? (
          <blockquote className="rounded-xl bg-[#FAFAFA] border border-black/[0.06] px-3 py-2.5 text-[13.5px] text-[var(--ink)] leading-relaxed">
            « {result.transcript} »
          </blockquote>
        ) : (
          <p className="rounded-xl bg-[#FAFAFA] border border-black/[0.06] px-3 py-2.5 text-[13px] text-[var(--secondary)] leading-relaxed">
            {t(
              "Audio reçu, mais la transcription vocale IA n'est pas active sur ce poste. Complétez par écrit ci-dessous ou choisissez un exemple.",
              "Audio received, but AI speech transcription is unavailable here. Type the note below or tap a sample.",
            )}
          </p>
        )}

        {/* Extracted facts */}
        <dl className="space-y-2 text-[13.5px]">
          {result.facts.parts.length > 0 && (
            <div className="flex items-start gap-2">
              <Package className="w-4 h-4 text-[var(--secondary)] shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <dt className="text-xs text-[var(--muted)]">
                  {t("Pièces repérées", "Parts spotted")}
                </dt>
                <dd className="mt-0.5 space-y-1">
                  {result.facts.parts.map((part, i) => (
                    <div
                      key={`${part.label}-${i}`}
                      className="flex items-center justify-between gap-2 flex-wrap"
                    >
                      <span className="font-medium text-[var(--ink)]">
                        {part.label}
                      </span>
                      {part.ref ? (
                        <span className="font-mono text-[11px] px-2 py-0.5 rounded-md bg-[#e8f4ef] text-[var(--accent)]">
                          {part.ref}
                        </span>
                      ) : (
                        <span className="text-xs text-[#874800]">
                          {t("Référence à vérifier", "Ref to confirm")}
                        </span>
                      )}
                    </div>
                  ))}
                </dd>
              </div>
            </div>
          )}

          {typeof result.facts.minutesOnSite === "number" && (
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--secondary)] shrink-0" />
              <dt className="text-[var(--secondary)]">
                {t("Temps sur place :", "Time on site:")}
              </dt>
              <dd className="font-medium text-[var(--ink)]">
                {result.facts.minutesOnSite} min
              </dd>
            </div>
          )}

          {result.facts.replacementAdvised && (
            <div className="rounded-xl bg-[#e8f4ef]/70 border border-[var(--accent)]/15 px-3 py-2 text-[13px] text-[#00483a]">
              <p className="font-semibold">
                {t("Remplacement signalé :", "Replacement flagged:")}{" "}
                {result.facts.replacementAdvised.what}
              </p>
              <p className="text-xs opacity-85 mt-0.5">
                « {result.facts.replacementAdvised.heard} »
              </p>
            </div>
          )}

          {result.facts.followUp && (
            <div className="text-[13px] text-[var(--secondary)]">
              <span className="font-medium text-[var(--ink)]">
                {t("Suite notée :", "Follow-up noted:")}{" "}
              </span>
              {result.facts.followUp}
            </div>
          )}
        </dl>

        {/* Honest reader attribution */}
        <div className="pt-2 border-t border-black/[0.06] flex items-center justify-between gap-2 text-[11.5px] text-[var(--muted)]">
          <span className="inline-flex items-center gap-1.5">
            {result.readBy === "ai" ? (
              <Sparkles className="w-3.5 h-3.5 text-[var(--accent)]" />
            ) : (
              <Cpu className="w-3.5 h-3.5 text-[var(--secondary)]" />
            )}
            {result.readBy === "ai"
              ? t(
                  `Lu par l'IA${result.model ? ` (${result.model})` : ""}`,
                  `Read by AI${result.model ? ` (${result.model})` : ""}`,
                )
              : t(
                  "Lu par les règles locales (sans IA)",
                  "Read by local rules (no AI)",
                )}
          </span>
          <span className="font-mono tabular-nums">{latencyLabel}</span>
        </div>
      </section>

      {/* 2. Ce qu'il manque — simple question + 1-thumb answer */}
      {result.facts.missing.length > 0 && (
        <section className="rounded-2xl bg-[#fff8eb] border border-[#874800]/20 p-4 space-y-3">
          <div className="flex items-start gap-2">
            <HelpCircle className="w-5 h-5 text-[#874800] shrink-0 mt-0.5" />
            <div>
              <h3 className="text-[14px] font-semibold text-[#6d3a00]">
                {t(
                  "Une précision avant de lancer la suite",
                  "One quick detail needed",
                )}
              </h3>
              <p className="text-xs text-[#874800] mt-0.5">
                {t(
                  "Rien n'est inventé : complétez simplement ce point.",
                  "Nothing is guessed: just answer below.",
                )}
              </p>
            </div>
          </div>

          <ul className="space-y-1.5">
            {result.facts.missing.map((q, idx) => (
              <li
                key={idx}
                className="rounded-xl bg-white border border-[#874800]/15 px-3 py-2 text-[14px] font-medium text-[var(--ink)]"
              >
                {q}
              </li>
            ))}
          </ul>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleSendReply();
                }
              }}
              placeholder={t(
                "Ex. : Électrovanne ELECV-POL-107, 30 min",
                "Ex: Valve ELECV-POL-107, 30 min",
              )}
              className="flex-1 min-h-[44px] px-3 rounded-xl bg-white border border-[#874800]/25 text-[14px] text-[var(--ink)] placeholder:text-[var(--muted)]"
            />
            <button
              type="button"
              disabled={busy || replyText.trim().length === 0}
              onClick={() => void handleSendReply()}
              aria-label={t("Envoyer la précision", "Send answer")}
              className="min-h-[44px] px-3.5 rounded-xl bg-[#874800] hover:bg-[#6d3a00] text-white text-sm font-semibold inline-flex items-center gap-1.5 shrink-0"
            >
              <Send className="w-4 h-4" />
              {t("Compléter", "Add")}
            </button>
          </div>
        </section>
      )}

      {/* 3. Ce qui se passe ensuite */}
      <section className="rounded-2xl bg-white border border-black/[0.08] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[var(--ink)] flex items-center gap-1.5">
            <ArrowRight className="w-4 h-4 text-[var(--accent)]" />
            {t("Ce qui se passe ensuite", "What happens next")}
          </h3>
          <span className="text-xs text-[var(--muted)]">
            {t("Règles vérifiées", "Rules checked")}
          </span>
        </div>

        {result.proposals.length === 0 ? (
          <p className="text-[13.5px] text-[var(--secondary)] leading-relaxed">
            {t(
              "La note est ajoutée au fil du dossier. Aucune action financière n'est lancée tant que les informations manquantes ne sont pas confirmées.",
              "The note is saved on the thread. No billing or order action starts until missing details are confirmed.",
            )}
          </p>
        ) : (
          <ul className="space-y-2.5">
            {result.proposals.map((prop) => {
              const kind = formatProposalKind(prop.kind, t);
              return (
                <li
                  key={prop.id}
                  className="rounded-xl bg-[#FAFAFA] border border-black/[0.06] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <Badge tone={kind.tone}>{kind.label}</Badge>
                    {typeof prop.amountHt === "number" && (
                      <span className="font-mono text-xs font-semibold text-[var(--ink)]">
                        {formatEur(prop.amountHt, lang)} excl. VAT
                      </span>
                    )}
                  </div>
                  <p className="text-[14px] font-semibold text-[var(--ink)] leading-snug">
                    {prop.title}
                  </p>
                  <p className="text-[13px] text-[var(--secondary)] leading-snug">
                    {prop.why}
                  </p>
                  {prop.message && (
                    <div className="mt-1.5 rounded-lg bg-white border border-black/[0.06] px-2.5 py-2 text-xs text-[var(--secondary)] flex items-start gap-2">
                      <MessageSquareText className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--accent)]" />
                      <span>
                        <strong className="text-[var(--ink)]">
                          {t("Message prêt (non envoyé) :", "Draft message (not sent):")}
                        </strong>{" "}
                        {prop.message}
                      </span>
                    </div>
                  )}
                  <p className="text-[11.5px] text-[var(--muted)] pt-0.5 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                    {prop.needsApproval
                      ? t(
                          `Validation humaine requise : ${prop.owner.name} (${prop.owner.role})`,
                          `Human approval required: ${prop.owner.name} (${prop.owner.role})`,
                        )
                      : t(
                          `Enregistré pour ${prop.owner.name} (${prop.owner.role})`,
                          `Queued for ${prop.owner.name} (${prop.owner.role})`,
                        )}
                  </p>
                </li>
              );
            })}
          </ul>
        )}

        <p className="rounded-xl bg-[#e8f4ef] px-3 py-2 text-[13px] font-medium text-[#00483a]">
          {t(
            "Transmis au bureau en direct. Vous pouvez passer au client suivant.",
            "Sent to the office live. You can head to the next customer.",
          )}
        </p>
      </section>
    </motion.div>
  );
}
