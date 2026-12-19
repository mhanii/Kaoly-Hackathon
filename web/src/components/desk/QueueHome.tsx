"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronRight,
  Clock,
  Lock,
  RotateCcw,
  ShieldCheck,
  UserCheck,
  XCircle,
} from "lucide-react";
import type { QueueCase, QueueGroup, QueueId } from "@/lib/types";
import { useSession } from "@/lib/store";
import { Badge, useLang } from "@/components/ui";
import { AGENTS, agentForProposalKind } from "./agents";
import { proposalTitle } from "./labels";

type Props = {
  groups: QueueGroup[];
  clientByJob: Record<string, { name: string; agency: "Gennevilliers" | "Vénissieux"; date: string }>;
};

const GROUP_LABELS: Record<
  QueueId,
  {
    nameFr: string;
    nameEn: string;
    typeFr: string;
    typeEn: string;
    typeTone: "info" | "warn" | "block" | "success";
    agentId: QueueId;
  }
> = {
  dispatch: {
    nameFr: "Retours déjà effectués",
    nameEn: "Already-done return visits",
    typeFr: "Temps",
    typeEn: "Time",
    typeTone: "warn",
    agentId: "dispatch",
  },
  billing: {
    nameFr: "Surfacturations contrats Lyon",
    nameEn: "Lyon contract overcharges",
    typeFr: "Trésorerie",
    typeEn: "Cash",
    typeTone: "block",
    agentId: "billing",
  },
  quotes: {
    nameFr: "Notes remplacement sans devis",
    nameEn: "Unquoted replacement notes",
    typeFr: "Revenu potentiel",
    typeEn: "Possible revenue",
    typeTone: "info",
    agentId: "quotes",
  },
  renewals: {
    nameFr: "Contrats échus sans relance",
    nameEn: "Lapsing contracts without notice",
    typeFr: "Revenu potentiel",
    typeEn: "Possible revenue",
    typeTone: "warn",
    agentId: "renewals",
  },
  reminders: {
    nameFr: "Impayés jamais relancés",
    nameEn: "Overdue invoices never reminded",
    typeFr: "Trésorerie",
    typeEn: "Cash",
    typeTone: "block",
    agentId: "reminders",
  },
};

function formatGroupMetric(
  g: QueueGroup,
  lang: "en" | "fr",
  t: (fr: string, en: string) => string,
): string {
  const fmtEur = (n: number) =>
    new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", {
      style: "currency",
      currency: "EUR",
      maximumFractionDigits: 0,
    }).format(n);

  switch (g.amountType) {
    case "visits":
      return `${g.count} ${t("visites", "visits")}`;
    case "unpriced":
      return `${g.count} ${t("notes", "notes")}`;
    case "refunds":
      return g.amount != null
        ? `${fmtEur(g.amount)}/${t("an", "yr")}`
        : `${g.count} ${t("factures", "invoices")}`;
    case "annual":
      return g.amount != null
        ? `${fmtEur(g.amount)}/${t("an", "yr")}`
        : `${g.count} ${t("contrats", "contracts")}`;
    case "receivable":
      return g.amount != null
        ? fmtEur(g.amount)
        : `${g.count} ${t("factures", "invoices")}`;
  }
}

function formatCaseAmount(n: number, lang: "en" | "fr"): string {
  return new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

export function QueueHome({ groups, clientByJob }: Props) {
  const { lang, t } = useLang();
  const reduced = useReducedMotion();
  const { decided, proposals: liveProposalsByJob, reset } = useSession();

  const [selectedGroup, setSelectedGroup] = useState<QueueId | "all">("all");
  const [showPermissions, setShowPermissions] = useState(true);

  // Merge live technician-triggered proposals into the shared queue at the top
  const liveCases = useMemo<QueueCase[]>(() => {
    const out: QueueCase[] = [];
    for (const [threadId, props] of Object.entries(liveProposalsByJob)) {
      const meta = clientByJob[threadId];
      for (const p of props) {
        const spec = agentForProposalKind(p.kind);
        const groupId: QueueId =
          spec.id === "brain" ? "dispatch" : spec.id;
        out.push({
          id: threadId,
          groupId,
          agent: spec.nameEn,
          client: meta?.name ?? threadId,
          agency: meta?.agency ?? "Gennevilliers",
          date: meta?.date ?? "2026-12-01",
          title: p.title,
          detail: p.why,
          amount: p.amountHt ?? null,
          proposal: p,
        });
      }
    }
    return out;
  }, [liveProposalsByJob, clientByJob]);

  const staticCases = useMemo(
    () => groups.flatMap((g) => g.cases),
    [groups],
  );

  const allCases = useMemo(() => {
    const seen = new Set<string>();
    const combined: QueueCase[] = [];
    for (const c of [...liveCases, ...staticCases]) {
      const key = `${c.id}:${c.proposal.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        combined.push(c);
      }
    }
    return combined;
  }, [liveCases, staticCases]);

  const visibleCases = useMemo(() => {
    if (selectedGroup === "all") return allCases;
    return allCases.filter((c) => c.groupId === selectedGroup);
  }, [allCases, selectedGroup]);

  const pendingCount = useMemo(
    () => allCases.filter((c) => !decided[c.proposal.id]).length,
    [allCases, decided],
  );
  const decidedCount = allCases.length - pendingCount;

  const firstPending =
    allCases.find((c) => !decided[c.proposal.id]) ?? allCases[0];

  return (
    <main className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 pt-6 pb-16 space-y-8">
      {/* 2-second CEO header + single primary CTA */}
      <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="max-w-[68ch]">
          <h1 className="text-[28px] sm:text-[36px] font-semibold tracking-[-0.035em] leading-[1.08] text-[var(--ink)]">
            {t(
              "Cinq fuites prouvées par vos données. Une file de validation.",
              "Five leaks proven by Brévane's data. One approval queue.",
            )}
          </h1>
          <p className="mt-2.5 text-[15px] text-[var(--secondary)] leading-relaxed">
            {t(
              "Les agents lisent vos exports et préparent les dossiers. Les règles vérifient chaque chiffre. Un humain approuve l'argent, les annulations et les messages clients.",
              "Agents read the CRM exports and draft actions. Fixed rules check every euro. Humans approve money, cancellations and customer messages.",
            )}
          </p>
        </div>

        {firstPending && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href={`/case/${firstPending.id}`}
              className="fil-btn primary min-h-[48px] px-5 text-[15px]"
            >
              <span>
                {t("Examiner le 1er dossier :", "Review first case:")}{" "}
                {firstPending.client}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </Link>
          </div>
        )}
      </section>

      {/* 1. Five bottlenecks as ONE calm list (euros, count, type — never summed) */}
      <section aria-labelledby="bottlenecks-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id="bottlenecks-heading"
            className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--ink)]"
          >
            {t(
              "Cinq fuites mesurées dans les exports Brévane",
              "Five bottlenecks measured in Brévane's exports",
            )}
          </h2>
          <span className="text-xs text-[var(--muted)]">
            {t(
              "Types distincts (trésorerie, revenu potentiel, temps) — jamais additionnés",
              "Mixed types (cash, possible revenue, time) — never summed into one total",
            )}
          </span>
        </div>

        <div className="rounded-[18px] bg-white border border-black/[0.06] shadow-[0_2px_3px_rgba(0,0,0,0.02)] overflow-hidden divide-y divide-black/[0.06]">
          {groups.map((g) => {
            const meta = GROUP_LABELS[g.id];
            const agent = AGENTS[meta.agentId];
            const active = selectedGroup === g.id;
            const liveCountInGroup =
              g.cases.length +
              liveCases.filter((c) => c.groupId === g.id).length;

            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedGroup(active ? "all" : g.id)}
                className={`w-full text-left px-4 sm:px-5 py-3.5 min-h-[64px] grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_150px_190px] items-center gap-2 md:gap-4 transition-colors ${
                  active
                    ? "bg-[#e8f4ef]/65"
                    : "hover:bg-[#FAFAFA]"
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold text-[var(--ink)]">
                      {lang === "fr" ? meta.nameFr : g.name}
                    </span>
                    <span className="text-xs text-[var(--muted)]">
                      · {lang === "fr" ? agent.nameFr : agent.nameEn}
                    </span>
                  </div>
                  <p className="text-[13px] text-[var(--secondary)] mt-0.5 leading-snug">
                    {g.sentence}
                  </p>
                </div>

                <div className="flex items-center md:justify-start">
                  <Badge tone={meta.typeTone}>
                    {lang === "fr" ? meta.typeFr : meta.typeEn}
                  </Badge>
                </div>

                <div className="flex items-baseline md:flex-col md:items-end justify-between gap-1">
                  <span className="font-mono text-[16px] font-semibold text-[var(--ink)] tabular-nums">
                    {formatGroupMetric(g, lang, t)}
                  </span>
                  <span className="font-mono text-[11.5px] text-[var(--muted)] tabular-nums">
                    {liveCountInGroup > 0
                      ? t(
                          `${liveCountInGroup} dossier(s) en file`,
                          `${liveCountInGroup} ready in queue`,
                        )
                      : t(
                          `${g.count} repérés`,
                          `${g.count} found in exports`,
                        )}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Shared human + agent approval queue */}
      <section aria-labelledby="queue-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="queue-heading"
              className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--ink)]"
            >
              {t("File partagée — dossiers à décider", "Shared queue — cases to decide")}
            </h2>
            <p className="text-[13px] text-[var(--secondary)]">
              <span className="font-mono font-medium text-[var(--ink)]">
                {pendingCount}
              </span>{" "}
              {t("en attente", "pending")}
              {" · "}
              <span className="font-mono font-medium text-[var(--accent)]">
                {decidedCount}
              </span>{" "}
              {t("décidés dans cette session", "decided this session")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", t("Tout", "All")],
                ["dispatch", t("Planning", "Dispatch")],
                ["billing", t("Facturation", "Billing")],
                ["quotes", t("Devis", "Quotes")],
                ["renewals", t("Renouvellements", "Renewals")],
                ["reminders", t("Relances", "Reminders")],
              ] as const
            ).map(([key, label]) => {
              const active = selectedGroup === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedGroup(key)}
                  className={`min-h-[40px] px-3.5 rounded-full text-xs font-medium transition-colors ${
                    active
                      ? "bg-[var(--accent)] text-white"
                      : "bg-white border border-black/[0.08] text-[var(--secondary)] hover:bg-neutral-100"
                  }`}
                >
                  {label}
                </button>
              );
            })}
            {decidedCount > 0 && (
              <button
                type="button"
                onClick={reset}
                className="min-h-[40px] px-3 rounded-full text-xs font-medium text-[var(--secondary)] hover:bg-neutral-100 inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {t("Réinitialiser", "Reset demo")}
              </button>
            )}
          </div>
        </div>

        <div className="rounded-[18px] bg-white border border-black/[0.06] shadow-[0_2px_3px_rgba(0,0,0,0.02)] overflow-hidden">
          <div className="hidden md:grid grid-cols-[minmax(0,1.4fr)_165px_185px_minmax(0,1.1fr)_110px_28px] gap-3 px-5 py-2.5 bg-[#FAFAFA] border-b border-black/[0.06] font-mono text-[11px] uppercase tracking-wider text-[var(--muted)]">
            <span>{t("Dossier & client", "Case & customer")}</span>
            <span>{t("Préparé par", "Prepared by")}</span>
            <span>{t("Humain qui décide", "Human decider")}</span>
            <span>{t("Prochaine action", "Next action")}</span>
            <span className="text-right">{t("Montant", "Amount")}</span>
            <span />
          </div>

          {visibleCases.length === 0 ? (
            <div className="p-6 text-center space-y-2">
              <p className="text-sm text-[var(--secondary)]">
                {t(
                  "Aucun dossier actif dans ce filtre pour le moment.",
                  "No active cases in this filter yet.",
                )}
              </p>
              <button
                type="button"
                onClick={() => setSelectedGroup("all")}
                className="min-h-[44px] px-4 rounded-full bg-[#FAFAFA] border border-black/10 text-xs font-medium text-[var(--ink)] hover:bg-neutral-100"
              >
                {t("Afficher toute la file", "Show all queued cases")}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-black/[0.06]">
              {visibleCases.map((c) => {
                const decision = decided[c.proposal.id];
                const agentSpec = AGENTS[c.groupId];
                const actionLabel = proposalTitle(c.proposal, lang);

                return (
                  <motion.div
                    key={`${c.id}:${c.proposal.id}`}
                    layout={!reduced}
                    transition={{ duration: 0.18 }}
                  >
                    <Link
                      href={`/case/${c.id}`}
                      className="px-4 sm:px-5 py-3.5 min-h-[62px] grid grid-cols-1 md:grid-cols-[minmax(0,1.4fr)_165px_185px_minmax(0,1.1fr)_110px_28px] items-center gap-2 md:gap-3 hover:bg-[#FAFAFA] transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[14.5px] font-semibold text-[var(--ink)] truncate">
                            {c.client}
                          </span>
                          {decision === "approve" && (
                            <Badge tone="success">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              {t("Approuvé", "Approved")}
                            </Badge>
                          )}
                          {decision === "reject" && (
                            <Badge tone="info">
                              <XCircle className="w-3.5 h-3.5" />
                              {t("Refusé", "Refused")}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-[var(--muted)] mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span>{c.agency}</span>
                          <span>·</span>
                          <span className="font-mono">{c.date}</span>
                          <span>·</span>
                          <span className="font-mono">{c.id}</span>
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5 text-[13px] text-[var(--secondary)]">
                        <Bot className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                        <span className="truncate">
                          {lang === "fr" ? agentSpec.nameFr : agentSpec.nameEn}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-[13px] text-[var(--ink)]">
                        <UserCheck className="w-3.5 h-3.5 text-[var(--secondary)] shrink-0" />
                        <span className="truncate">{c.proposal.owner.name}</span>
                      </div>

                      <div className="min-w-0">
                        <span className="text-[13.5px] font-medium text-[var(--ink)] block truncate">
                          {actionLabel}
                        </span>
                        <span className="text-xs text-[var(--muted)] block truncate">
                          {c.proposal.needsApproval
                            ? t("Accord humain requis", "Human gate required")
                            : t("Contrôle rapide", "Quick review")}
                        </span>
                      </div>

                      <div className="md:text-right font-mono text-[13.5px] font-semibold text-[var(--ink)] tabular-nums">
                        {c.amount != null ? formatCaseAmount(c.amount, lang) : "—"}
                      </div>

                      <div className="hidden md:flex justify-end text-[var(--muted)]">
                        <ChevronRight className="w-4 h-4" />
                      </div>
                    </Link>
                  </motion.div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* 3. Controlled agent boundary cards: May read / May draft / Can never do */}
      <section aria-labelledby="agents-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="agents-heading"
              className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--ink)] flex items-center gap-2"
            >
              <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
              {t(
                "Limites fixes de chaque agent",
                "Fixed boundaries of every controlled agent",
              )}
            </h2>
            <p className="text-[13px] text-[var(--secondary)]">
              {t(
                "Workflows encadrés par des règles en code et un modèle de lecture optionnel — jamais autonomes.",
                "Rule-bound workflows with an optional reader model — never autonomous.",
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowPermissions((v) => !v)}
            className="min-h-[40px] px-3.5 rounded-full bg-white border border-black/[0.08] text-xs font-medium text-[var(--secondary)] hover:bg-neutral-100"
          >
            {showPermissions
              ? t("Masquer les permissions", "Hide permissions")
              : t("Afficher les permissions", "Show permissions")}
          </button>
        </div>

        {showPermissions && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {Object.values(AGENTS).map((agent) => (
              <div
                key={agent.id}
                className="rounded-[16px] bg-white border border-black/[0.06] p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14.5px] font-semibold text-[var(--ink)]">
                    {lang === "fr" ? agent.nameFr : agent.nameEn}
                  </h3>
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] inline-flex items-center gap-1">
                    <Lock className="w-3 h-3" />
                    {t("Contrôlé", "Gated")}
                  </span>
                </div>
                <dl className="space-y-1.5 text-[13px]">
                  <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-2">
                    <dt className="font-mono text-[11px] uppercase tracking-wider text-[var(--muted)] pt-0.5">
                      {t("Peut lire", "May read")}
                    </dt>
                    <dd className="text-[var(--secondary)] leading-snug">
                      {lang === "fr" ? agent.mayReadFr : agent.mayReadEn}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-2">
                    <dt className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent)] pt-0.5">
                      {t("Peut préparer", "May draft")}
                    </dt>
                    <dd className="text-[var(--ink)] leading-snug">
                      {lang === "fr" ? agent.mayDraftFr : agent.mayDraftEn}
                    </dd>
                  </div>
                  <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-2">
                    <dt className="font-mono text-[11px] uppercase tracking-wider text-[#ad3024] pt-0.5">
                      {t("Jamais seul", "Can never do")}
                    </dt>
                    <dd className="text-[#7c1f16] font-medium leading-snug">
                      {lang === "fr" ? agent.canNeverFr : agent.canNeverEn}
                    </dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Quiet secondary shortcuts */}
      <footer className="pt-2 border-t border-black/[0.06] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--muted)]">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5" />
          {t(
            "Données synthétiques Brévane (1 déc. 2024 – 5 déc. 2026).",
            "Synthetic Brévane dataset (1 Dec 2024 – 5 Dec 2026).",
          )}
        </span>
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/brain"
            className="font-medium text-[var(--accent)] hover:underline"
          >
            {t("Modifier une règle dans le Cerveau", "Edit a rule in Company Brain")}
          </Link>
          <Link
            href="/planning"
            className="font-medium text-[var(--secondary)] hover:text-[var(--ink)]"
          >
            {t("Voir tout le planning (190)", "View full week plan (190)")}
          </Link>
          <Link
            href="/technicien"
            className="font-medium text-[var(--secondary)] hover:text-[var(--ink)]"
          >
            {t("Ajouter une note vocale", "Add a voice note")}
          </Link>
        </div>
      </footer>
    </main>
  );
}
