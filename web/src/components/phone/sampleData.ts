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
 * All equipment, parts and wording reflect real Brévane data.
 */
export const SAMPLE_NOTES: SampleNote[] = [
  {
    id: "replacement-quote",
    labelFr: "Dépannage fini + armoire à remplacer",
    labelEn: "Fixed + cabinet replacement quote",
    hintFr: "Déclenche un brouillon de devis le jour même",
    hintEn: "Drafts a same-day replacement quote",
    text: "Dépannage fini sur l'armoire réfrigérée Glacéo, j'ai changé le thermostat THERM-UNI-100 en 45 minutes. Par contre le caisson est très vieux et givre tout le temps, prévoir le remplacement de l'armoire, il faut faire un devis.",
    recommendedJobId: "PLAN-2026-0145",
  },
  {
    id: "missing-part-question",
    labelFr: "Pièce manquante (sans référence)",
    labelEn: "Missing part (unnamed)",
    hintFr: "Pose une question au lieu d'inventer une pièce",
    hintEn: "Asks a question instead of guessing a part",
    text: "Je suis passé voir la machine à glaçons, elle fuit toujours à l'arrivée d'eau. Il manque une pièce à commander pour revenir, mais je n'ai pas la référence sur moi.",
    recommendedJobId: "PLAN-2026-0150",
  },
  {
    id: "lyon-contract-check",
    labelFr: "Dépannage sous contrat (Lyon)",
    labelEn: "Lyon contract visit (billing guard)",
    hintFr: "Vérifie la couverture contrat avant facturation",
    hintEn: "Checks contract cover before invoicing",
    text: "Intervention terminée sur la machine à glaçons sous contrat, électrovanne ELECV-POL-107 remplacée en 40 minutes, tout tourne correctement.",
    recommendedJobId: "PLAN-2026-0097",
  },
  {
    id: "already-fixed-site",
    labelFr: "Client indique que c'est déjà réparé",
    labelEn: "Customer says already fixed",
    hintFr: "Prépare un message client sans rien envoyer seul",
    hintEn: "Drafts a customer check without sending automatically",
    text: "Je viens d'arriver chez le client, il me dit que le compresseur COMP-KAL-114 a déjà été changé la semaine dernière et que la chambre froide tourne bien. Je repars sans toucher.",
    recommendedJobId: "PLAN-2026-0008",
  },
];

/**
 * Subset of real 1 Dec 2026 planned jobs from data/brevane.db.
 * Used only while /api/plan is not yet merged; replaced automatically by real plan data.
 */
export const FALLBACK_JOBS: PlanJob[] = [
  {
    id: "PLAN-2026-0145",
    date: "2026-12-01",
    slot: "08:00-10:00",
    agency: "Gennevilliers",
    client: { ref: "CLI-13008", name: "Le Bistrot Saigon Nord 9", city: "Paris" },
    equipment: {
      id: "EQ-139705",
      label: "Armoire réfrigérée",
      brand: "Glacéo",
    },
    technician: { id: "E058", name: "Sandrine Henry" },
    kind: "depannage",
    priority: "P2",
    status: "en_cours",
    checks: [],
  },
  {
    id: "PLAN-2026-0008",
    date: "2026-12-01",
    slot: "08:00-10:00",
    agency: "Gennevilliers",
    client: {
      ref: "CLI-10644",
      name: "Pizzeria Fratelli Paris-15e",
      city: "Paris 15e",
    },
    equipment: {
      id: "EQ-110282",
      label: "Chambre froide positive",
      brand: "Kalda",
    },
    technician: { id: "E059", name: "Stéphane Paris" },
    kind: "revisite",
    priority: "P1",
    status: "planifiee",
    part: {
      ref: "COMP-KAL-114",
      label: "Compresseur hermétique Kalda 114",
    },
    contract: { id: "CT-IDF-0155", plan: "Confort", active: true },
    checks: [
      {
        kind: "already_done",
        severity: "block",
        title: "Pièce déjà posée le 26 nov. — à confirmer avec le client",
        detail:
          "Le compresseur COMP-KAL-114 a été posé (INT-IDF-2026-18135) et facturé 718,11 € (FA2026-013806). Confirmer avec le client avant de partir.",
        evidence: [
          {
            file: "interventions_idf.csv",
            rowId: "INT-IDF-2026-18135",
            date: "2026-11-26",
            quote: "Pose COMP-KAL-114, panne close",
          },
          {
            file: "factures_idf_sage.csv",
            rowId: "FA2026-013806",
            date: "2026-11-27",
            quote: "Facture émise 718,11 € TTC",
          },
        ],
      },
    ],
  },
  {
    id: "PLAN-2026-0150",
    date: "2026-12-01",
    slot: "08:00-10:00",
    agency: "Gennevilliers",
    client: {
      ref: "CLI-12487",
      name: "Le Kebab Istanbul Nord 21",
      city: "Saint-Denis",
    },
    equipment: {
      id: "EQ-133534",
      label: "Machine à glaçons",
      brand: "Inoxa",
    },
    technician: { id: "E061", name: "Thomas Huet" },
    kind: "depannage",
    priority: "P1",
    status: "en_cours",
    checks: [],
  },
  {
    id: "PLAN-2026-0097",
    date: "2026-12-01",
    slot: "15:30-17:30",
    agency: "Vénissieux",
    client: {
      ref: "411LY0912",
      name: "L'Auberge Sauvage Bis 3",
      city: "Lyon",
    },
    equipment: {
      id: "EQ-258114",
      label: "Machine à glaçons",
      brand: "Frigonord",
    },
    technician: { id: "E097", name: "Laurent Maillard" },
    kind: "preventive",
    priority: "P3",
    status: "planifiee",
    contract: { id: "CT-LY-1501", plan: "Premium", active: true },
    checks: [],
  },
  {
    id: "PLAN-2026-0010",
    date: "2026-12-01",
    slot: "13:30-15:30",
    agency: "Vénissieux",
    client: { ref: "411LY0318", name: "La du Port Bis 20", city: "Lyon" },
    equipment: { id: "EQ-245990", label: "Four mixte", brand: "Inoxa" },
    technician: { id: "E093", name: "Hélène Dumas" },
    kind: "revisite",
    priority: "P1",
    status: "planifiee",
    part: {
      ref: "REGUL-INO-100",
      label: "Régulateur électronique Inoxa 100",
    },
    contract: { id: "CT-LY-1275", plan: "Confort", active: true },
    checks: [],
  },
  {
    id: "PLAN-2026-0151",
    date: "2026-12-01",
    slot: "08:00-10:00",
    agency: "Gennevilliers",
    client: {
      ref: "CLI-21595",
      name: "Café du Commerce Centre 73",
      city: "Paris",
    },
    equipment: {
      id: "EQ-240662",
      label: "Chambre froide négative",
      brand: "Inoxa",
    },
    technician: { id: "E072", name: "Julien Dufour" },
    kind: "depannage",
    priority: "P2",
    status: "en_cours",
    contract: { id: "CT-IDF-1135", plan: "Premium", active: false },
    checks: [
      {
        kind: "contract_expired",
        severity: "warn",
        title: "Contrat échu non renouvelé",
        detail: "Le contrat Premium n'est plus actif ; à confirmer au bureau.",
        evidence: [
          {
            file: "contrats_maintenance.csv",
            rowId: "CT-IDF-1135",
            quote: "Statut : échu non renouvelé",
          },
        ],
      },
    ],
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
