import type {
  Check,
  Facts,
  PlanJob,
  ProposalKind,
  ThreadEvent,
} from "@/lib/types";

export type SampleNote = {
  id: string;
  labelFr: string;
  labelEn: string;
  hintFr: string;
  hintEn: string;
  text: string;
  recommendedJobId?: string;
};

/**
 * 1-tap realistic French field notes mapped to the 4 demo scenarios.
 * Every part reference and job ID comes from data/brevane.db.
 */
export const SAMPLE_NOTES: SampleNote[] = [
  {
    id: "replacement-quote",
    labelFr: "Dépannage fini + armoire à remplacer",
    labelEn: "Fixed + cabinet replacement quote",
    hintFr: "Déclenche un brouillon de devis le jour même",
    hintEn: "Drafts a same-day replacement quote",
    text: "Dépannage terminé sur l'armoire réfrigérée Glacéo, j'ai remplacé le thermostat THERM-UNI-100 en 45 minutes, tout est ok. Par contre le meuble est trop vieux, il faut remplacer l'armoire, prévoir un devis de remplacement.",
    recommendedJobId: "PLAN-2026-0145",
  },
  {
    id: "missing-part-question",
    labelFr: "Pièce manquante (sans référence)",
    labelEn: "Missing part (unnamed)",
    hintFr: "Pose une question au lieu d'inventer une pièce",
    hintEn: "Asks a question instead of guessing a part",
    text: "Je suis passé voir la machine à glaçons, elle fuit toujours. Il manque une pièce à commander pour revenir mais je n'ai pas la référence sur moi.",
    recommendedJobId: "PLAN-2026-0150",
  },
  {
    id: "lyon-contract-check",
    labelFr: "Dépannage sous contrat (Lyon)",
    labelEn: "Lyon contract visit (billing guard)",
    hintFr: "Bloque la surfacturation grâce aux règles du contrat",
    hintEn: "Blocks overcharging using contract rules",
    text: "Intervention terminée sur la machine à glaçons sous contrat, électrovanne ELECV-POL-107 remplacée en 40 minutes, tout fonctionne.",
    recommendedJobId: "PLAN-2026-0097",
  },
  {
    id: "client-absent",
    labelFr: "Client absent sur place",
    labelEn: "Customer absent on arrival",
    hintFr: "Prépare un message client sans rien envoyer seul",
    hintEn: "Drafts a customer message without sending it",
    text: "Client absent à mon arrivée sur place, porte close, personne ne répond.",
    recommendedJobId: "PLAN-2026-0146",
  },
];

export function formatJobKind(
  kind: PlanJob["kind"],
  t: (fr: string, en: string) => string,
): string {
  switch (kind) {
    case "depannage":
      return t("Dépannage", "Repair");
    case "revisite":
      return t("Retour pièce", "Return visit");
    case "preventive":
      return t("Entretien", "Preventive");
  }
}

export function formatJobStatus(
  status: PlanJob["status"],
  t: (fr: string, en: string) => string,
): string {
  switch (status) {
    case "en_cours":
      return t("En cours", "In progress");
    case "planifiee":
      return t("Prévue", "Scheduled");
    case "en_attente_piece":
      return t("Attente pièce", "Waiting part");
  }
}

export function formatOutcome(
  outcome: Facts["outcome"],
  t: (fr: string, en: string) => string,
): { label: string; tone: "success" | "warn" | "block" | "info" } {
  switch (outcome) {
    case "fixed":
      return { label: t("Réparé", "Fixed"), tone: "success" };
    case "part_needed":
      return { label: t("Pièce à commander", "Part needed"), tone: "warn" };
    case "not_fixed":
      return { label: t("Non résolu", "Not fixed"), tone: "block" };
    case "client_absent":
      return { label: t("Client absent", "Customer absent"), tone: "warn" };
    default:
      return { label: t("À préciser", "Needs detail"), tone: "info" };
  }
}

export function formatProposalKind(
  kind: ProposalKind,
  t: (fr: string, en: string) => string,
): { label: string; tone: "info" | "warn" | "block" | "success" } {
  switch (kind) {
    case "cancel_visit":
      return {
        label: t("Annulation à valider", "Cancel to approve"),
        tone: "warn",
      };
    case "close_job":
      return { label: t("Clôture dossier", "Close job"), tone: "success" };
    case "draft_invoice":
      return { label: t("Facture préparée", "Draft invoice"), tone: "info" };
    case "block_invoice":
      return {
        label: t("Facture bloquée (règle)", "Invoice blocked"),
        tone: "block",
      };
    case "draft_quote":
      return { label: t("Devis préparé", "Draft quote"), tone: "success" };
    case "warranty_claim":
      return { label: t("Garantie fabricant", "Warranty claim"), tone: "warn" };
    case "customer_message":
      return {
        label: t("Message prêt (non envoyé)", "Draft message"),
        tone: "info",
      };
    case "order_part":
      return { label: t("Commande pièce", "Order part"), tone: "warn" };
  }
}

export function formatCheckKind(
  kind: Check["kind"],
  t: (fr: string, en: string) => string,
): string {
  switch (kind) {
    case "already_done":
      return t("Semble déjà fait", "Looks already done");
    case "double_booked":
      return t("Double créneau", "Double booked");
    case "part_missing":
      return t("Pièce en rupture", "Part out of stock");
    case "part_on_shelf":
      return t("Pièce au magasin", "Part on shelf");
    case "contract_expired":
      return t("Contrat échu", "Contract lapsed");
  }
}

export function formatEventKind(
  kind: ThreadEvent["kind"],
  t: (fr: string, en: string) => string,
): string {
  switch (kind) {
    case "call":
      return t("Appel", "Call");
    case "visit":
      return t("Passage", "Visit");
    case "part":
      return t("Pièce", "Part");
    case "return":
      return t("Retour", "Return");
    case "quote":
      return t("Devis", "Quote");
    case "invoice":
      return t("Facture", "Invoice");
    case "payment":
      return t("Paiement", "Payment");
    case "planned":
      return t("Prévu", "Planned");
    case "note":
      return t("Note terrain", "Field note");
    case "decision":
      return t("Décision", "Decision");
  }
}

export function formatDayShort(dateIso: string, lang: "fr" | "en"): string {
  if (dateIso === "2026-12-01") {
    return lang === "fr" ? "Mar. 1 déc." : "Tue 1 Dec";
  }
  const d = new Date(dateIso + "T12:00:00");
  if (Number.isNaN(d.getTime())) return dateIso;
  return new Intl.DateTimeFormat(lang === "fr" ? "fr-FR" : "en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(d);
}

export function formatEur(amount: number, lang: "fr" | "en"): string {
  return new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-GB", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
