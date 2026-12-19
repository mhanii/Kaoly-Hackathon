import type { QueueId } from "@/lib/types";

export type AgentId = QueueId | "brain";

export type AgentSpec = {
  id: AgentId;
  nameEn: string;
  nameFr: string;
  roleEn: string;
  roleFr: string;
  mayReadEn: string;
  mayReadFr: string;
  mayDraftEn: string;
  mayDraftFr: string;
  canNeverEn: string;
  canNeverFr: string;
};

/**
 * Fixed permission cards for every controlled workflow agent (SPEC v2).
 * Workflows with deterministic rules + optional reader model; never autonomous.
 */
export const AGENTS: Record<AgentId, AgentSpec> = {
  dispatch: {
    id: "dispatch",
    nameEn: "Dispatch guard",
    nameFr: "Garde planning",
    roleEn: "Catches already-done return visits and missing-part trips before the van leaves.",
    roleFr: "Repère les retours déjà effectués et pièces absentes avant le départ du camion.",
    mayReadEn: "Planned visits, recent completed jobs, Sage/EBP invoices, branch stock.",
    mayReadFr: "Interventions prévues, passages récents, factures Sage/EBP, stock agence.",
    mayDraftEn: "Visit cancellation proposals, part reservations, French customer check messages.",
    mayDraftFr: "Propositions d'annulation, sorties magasin, messages de confirmation client.",
    canNeverEn: "Cancel a visit, send a message to a customer, or reorder stock alone.",
    canNeverFr: "Annuler une visite, envoyer un message client ou commander seul.",
  },
  billing: {
    id: "billing",
    nameEn: "Billing guard",
    nameFr: "Garde facturation",
    roleEn: "Checks Lyon and Paris invoices against active maintenance contracts and 2026 rates.",
    roleFr: "Vérifie les factures Lyon et Paris face aux contrats actifs et à la grille 2026.",
    mayReadEn: "Maintenance contracts, equipment register, 2026 rate card, draft invoices.",
    mayReadFr: "Contrats de maintenance, parc équipements, grille 2026, brouillons de factures.",
    mayDraftEn: "Blocked overcharges, corrected line diffs, credit-note drafts.",
    mayDraftFr: "Blocages de surfacturation, lignes corrigées, projets d'avoir.",
    canNeverEn: "Issue an invoice, refund money, or override contract terms alone.",
    canNeverFr: "Émettre une facture, rembourser ou modifier un contrat seul.",
  },
  quotes: {
    id: "quotes",
    nameEn: "Quote drafter",
    nameFr: "Préparateur devis",
    roleEn: "Turns technician replacement notes into structured same-day quote drafts.",
    roleFr: "Transforme les notes de remplacement technicien en brouillons de devis le jour même.",
    mayReadEn: "Technician reports, equipment age/brand, parts catalogue.",
    mayReadFr: "Rapports techniciens, âge et marque des appareils, catalogue pièces.",
    mayDraftEn: "Replacement quote skeletons with equipment provenance for sales pricing.",
    mayDraftFr: "Trames de devis de remplacement avec provenance équipement pour chiffrage.",
    canNeverEn: "Quote a price, commit delivery dates, or email a customer alone.",
    canNeverFr: "Chiffrer un prix, engager un délai ou écrire au client seul.",
  },
  renewals: {
    id: "renewals",
    nameEn: "Renewal agent",
    nameFr: "Suivi renouvellements",
    roleEn: "Flags contracts approaching expiry or already lapsed without renewal outreach.",
    roleFr: "Signale les contrats échus ou proches d'échéance sans relance de renouvellement.",
    mayReadEn: "Maintenance contracts, renewal clauses, recent correspondence, scheduled visits.",
    mayReadFr: "Contrats de maintenance, clauses de reconduction, échanges récents, planning.",
    mayDraftEn: "French renewal outreach drafts and pre-visit coverage checks.",
    mayDraftFr: "Projets de relance renouvellement et vérifications avant passage.",
    canNeverEn: "Renew a contract, change pricing, or send outreach alone.",
    canNeverFr: "Reconduire un contrat, changer un tarif ou envoyer une relance seul.",
  },
  reminders: {
    id: "reminders",
    nameEn: "Reminder agent",
    nameFr: "Suivi recouvrement",
    roleEn: "Surfaces overdue receivables that have never received a payment reminder.",
    roleFr: "Remonte les factures échues qui n'ont encore jamais reçu de relance.",
    mayReadEn: "Sage and EBP ledgers, payment dates, open disputes, reminder history.",
    mayReadFr: "Balances Sage et EBP, échéances, litiges ouverts, historique de relances.",
    mayDraftEn: "Prioritised reminder queues and French polite payment follow-ups.",
    mayDraftFr: "Files de relance priorisées et courriers de suivi de règlement.",
    canNeverEn: "Send a dunning notice, freeze an account, or waive a balance alone.",
    canNeverFr: "Envoyer une mise en demeure, bloquer un compte ou annuler une créance seul.",
  },
  brain: {
    id: "brain",
    nameEn: "Brain keeper",
    nameFr: "Gardien des règles",
    roleEn: "Translates plain-language policy changes into typed diffs tested on real cases.",
    roleFr: "Traduit une consigne en langage clair en diff typé testé sur les vrais dossiers.",
    mayReadEn: "Typed company settings, policy version history, active queue cases.",
    mayReadFr: "Paramètres d'entreprise typés, historique des versions, dossiers en file.",
    mayDraftEn: "Before/after setting proposals with exact real-case impact counts.",
    mayDraftFr: "Propositions avant/après avec l'impact exact sur les dossiers réels.",
    canNeverEn: "Activate a rule, edit locked legal/contract duties, or execute arbitrary code.",
    canNeverFr: "Activer une règle, toucher aux obligations légales ou exécuter du code.",
  },
};

export function agentForGroup(groupId: QueueId): AgentSpec {
  return AGENTS[groupId];
}

export function agentForProposalKind(kind: string): AgentSpec {
  switch (kind) {
    case "draft_quote":
      return AGENTS.quotes;
    case "block_invoice":
    case "draft_invoice":
    case "warranty_claim":
      return AGENTS.billing;
    case "customer_message":
      return AGENTS.renewals;
    default:
      return AGENTS.dispatch;
  }
}
