// Deterministic business rules. Pure functions, no I/O, no imports at run time: unit tested with node --test.
// Sources: conditions_contrats_2026.md, grille_tarifaire_2026.md, garanties_fabricants.md (data/kaoly/.../documents).
import type { Agency, Evidence, Facts, Line, PlanJob, ProposalKind } from "./types";

export type CataloguePart = {
  ref: string; label: string; family: string; brand: string | null;
  buyHt: number | null; sellHt: number | null; stock: Record<Agency, number>;
};
export type ThreadCtx = {
  contract: null | { id: string; plan: "Essentiel" | "Confort" | "Premium"; active: boolean; status: string; start?: string | null; end?: string | null };
  equipment: null | { id: string; type: string; brand: string; model?: string; commissioned?: string | null; soldByBrevane?: boolean; contractId?: string | null };
  clientActive: boolean;
  originId?: string | null;
};
export type ProposalDraft = {
  kind: ProposalKind; title: string; why: string; rule: { id: string; text: string };
  evidence: Evidence[]; needsApproval: boolean; owner: { role: string; name: string };
  lines?: Line[]; amountHt?: number; message?: string;
};

// ---------- money ----------
/** 2026 rate card, out-of-contract service calls. */
export const RATES: Record<Agency, { travel: number; hour: number; label: string }> = {
  Gennevilliers: { travel: 79, hour: 92, label: "Île-de-France" },
  "Vénissieux": { travel: 69, hour: 86, label: "Lyon" },
};
export const WARRANTY_LABOUR_HT = 65;
export const WARRANTY_CLAIM_DAYS = 60;
export const WARRANTY_MONTHS: Record<string, number> = {
  Polarys: 24, "Glacéo": 24, Vulcane: 24, Frigonord: 12, Thermaline: 12, Inoxa: 12, Kalda: 12,
};
/** Consumables: never covered by a manufacturer warranty. */
export const CONSUMABLE_FAMILIES = ["FLUID", "FILTR", "JOINT", "SONDE", "THERM", "CONTA", "CONDO"];

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const eur = (n: number) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n).replace(/\u202f/g, " ");

/** Labour billed per half-hour started, one-hour minimum. */
export function billableHours(minutes: number): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 1;
  return Math.max(1, Math.ceil(minutes / 30) / 2);
}

export type PricedPart = { ref: string; label: string; qty: number; sellHt: number };
export type PriceInput = {
  agency: Agency;
  kind: PlanJob["kind"];
  contract: { plan: "Essentiel" | "Confort" | "Premium"; active: boolean } | null | undefined;
  minutes: number;
  parts: PricedPart[];
  clientAbsent?: boolean;
};
export type PriceResult = {
  lines: Line[]; totalHt: number;
  /** What a rate-card invoice would charge if nobody checked the contract (today's habit). */
  naiveTotalHt: number;
  covered: string[];
};

export function priceVisit(i: PriceInput): PriceResult {
  const r = RATES[i.agency];
  const plan = i.contract?.active ? i.contract.plan : null;
  const isReturn = i.kind === "revisite";
  const lines: Line[] = [];
  const covered: string[] = [];
  const add = (label: string, qty: number, unitHt: number, coveredBy?: string) => {
    lines.push({ label, qty, unitHt: round2(unitHt), totalHt: coveredBy ? 0 : round2(qty * unitHt), ...(coveredBy ? { coveredBy } : {}) });
    if (coveredBy) covered.push(coveredBy);
  };
  if (i.clientAbsent) {
    add(`Déplacement ${r.label}`, 1, r.travel, plan ? `Contrat ${plan} : client absent, rien à facturer` : isReturn ? "Retour : déplacement jamais refacturé" : undefined);
  } else {
    // Travel: included in every plan; a return trip is never billed again.
    add(`Déplacement ${r.label}`, 1, r.travel,
      isReturn ? "Retour : déplacement jamais refacturé" : plan ? `Contrat ${plan} : déplacement inclus` : undefined);
    // Labour: Confort and Premium include it; on a return, only out-of-contract customers pay it.
    const h = billableHours(i.minutes);
    add(`Main-d'œuvre (${String(h).replace(".", ",")} h)`, h, r.hour,
      plan === "Confort" || plan === "Premium" ? `Contrat ${plan} : main-d'œuvre incluse`
        : isReturn && plan ? `Contrat ${plan} : main-d'œuvre du retour non facturée` : undefined);
    // Parts: only Premium includes them.
    for (const p of i.parts) add(p.label, p.qty, p.sellHt, plan === "Premium" ? "Contrat Premium : pièces incluses" : undefined);
  }
  const totalHt = round2(lines.reduce((s, l) => s + l.totalHt, 0));
  const naiveTotalHt = round2(lines.reduce((s, l) => s + l.qty * l.unitHt, 0));
  return { lines, totalHt, naiveTotalHt, covered };
}

// ---------- warranty ----------
export function addMonths(iso: string, months: number): string {
  const d = new Date(iso.slice(0, 10) + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}
export function addDays(iso: string, days: number): string {
  const d = new Date(iso.slice(0, 10) + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export type WarrantyResult =
  | { eligible: true; until: string; claimBy: string; amountHt: number }
  | { eligible: false; reason: string };

export function warranty(part: CataloguePart, brand: string | undefined, commissioned: string | null | undefined, replacedOn: string): WarrantyResult {
  if (CONSUMABLE_FAMILIES.includes(part.family)) return { eligible: false, reason: "pièce consommable, exclue de la garantie" };
  const months = brand ? WARRANTY_MONTHS[brand] : undefined;
  if (!months) return { eligible: false, reason: "fabricant inconnu" };
  if (!commissioned) return { eligible: false, reason: "date de mise en service inconnue" };
  const until = addMonths(commissioned, months);
  if (replacedOn.slice(0, 10) > until) return { eligible: false, reason: `garantie ${brand} de ${months} mois terminée` };
  return { eligible: true, until, claimBy: addDays(replacedOn, WARRANTY_CLAIM_DAYS), amountHt: round2((part.buyHt ?? 0) + WARRANTY_LABOUR_HT) };
}

// ---------- slot clashes, stock ----------
export function slotClashes(jobs: Pick<PlanJob, "id" | "date" | "slot" | "technician">[]): string[][] {
  const m = new Map<string, string[]>();
  for (const j of jobs) {
    const k = `${j.technician.id}|${j.date}|${j.slot}`;
    m.set(k, [...(m.get(k) ?? []), j.id]);
  }
  return [...m.values()].filter((v) => v.length > 1);
}
export function stockStatus(part: CataloguePart, agency: Agency, inVan: number): "van" | "local" | "other_agency" | "none" {
  if (inVan > 0) return "van";
  if ((part.stock[agency] ?? 0) > 0) return "local";
  const other: Agency = agency === "Gennevilliers" ? "Vénissieux" : "Gennevilliers";
  return (part.stock[other] ?? 0) > 0 ? "other_agency" : "none";
}

// ---------- privacy ----------
export function maskPersonal(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[e-mail masqué]")
    .replace(/(\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/g, "[numéro masqué]");
}

// ---------- French rules reader (used when the AI is unavailable) ----------
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, " ");
const WORD_NUM: Record<string, number> = {
  un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, douze: 12, quinze: 15,
  vingt: 20, "vingt-cinq": 25, trente: 30, quarante: 40, "quarante-cinq": 45, cinquante: 50, soixante: 60, "quatre-vingt-dix": 90,
};
const FAMILY_WORDS: [RegExp, string, string][] = [
  [/compresseur/, "COMP", "compresseur"],
  [/ventilateur (d |de l )?evaporateur|ventilo (d )?evap/, "VEVAP", "ventilateur évaporateur"],
  [/ventilateur (du |de )?condenseur|ventilo (du )?condenseur/, "VCOND", "ventilateur condenseur"],
  [/regulateur|carte (de commande|electronique|mere)/, "REGUL", "régulateur / carte de commande"],
  [/sonde/, "SONDE", "sonde de température"],
  [/thermostat/, "THERM", "thermostat"],
  [/joint/, "JOINT", "joint de porte"],
  [/resistance de degivrage|resistance degivrage/, "RESIS", "résistance de dégivrage"],
  [/detendeur/, "DETEN", "détendeur"],
  [/filtre/, "FILTR", "filtre déshydrateur"],
  [/fluide|gaz|recharge|r404|r134|r290|r452/, "FLUID", "recharge de fluide"],
  [/pompe/, "POMPE", "pompe de vidange"],
  [/electrovanne|electro-vanne/, "ELECV", "électrovanne"],
  [/contacteur|relais/, "CONTA", "contacteur / relais"],
  [/condensateur/, "CONDO", "condensateur de démarrage"],
  [/bras de (lavage|rincage)/, "BRAS", "bras de lavage"],
  [/surchauffeur|chaudiere/, "SURCH", "surchauffeur"],
  [/generateur de vapeur|resistance (du )?four/, "GENVA", "générateur de vapeur"],
  [/charniere|ferme-porte|ferme porte/, "CHARN", "charnière / ferme-porte"],
  [/moteur d extraction|moteur extraction/, "MOTEX", "moteur d'extraction"],
];
const REF_RE = /\b([A-Z]{2,12}-(?:[A-Z]{2,10}-)?\d{2,8})\b/gi;

export function parseMinutes(t: string): number | undefined {
  const s = norm(t).replace(/\s+/g, " ");
  let m = s.match(/(\d+)\s*h\s*(\d{1,2})?\b/);
  if (m) return Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0);
  m = s.match(/(\d+)\s*(min|minutes|mn)\b/);
  if (m) return Number(m[1]);
  if (/trois quarts? d heure/.test(s)) return 45;

  if (/demi-heure|demi heure/.test(s)) return 30;
  if (/quart d heure/.test(s)) return 15;
  m = s.match(/\b([a-z-]+|\d+)\s+heures?(\s+(?:et demie?|trente|30))?\b/);
  if (m && (WORD_NUM[m[1]] || /^\d+$/.test(m[1]))) return (WORD_NUM[m[1]] ?? Number(m[1])) * 60 + (m[2] ? 30 : 0);
  m = s.match(/\b([a-z-]+)\s+minutes?\b/);
  if (m && WORD_NUM[m[1]]) return WORD_NUM[m[1]];
  return undefined;
}

export function readRules(
  text: string,
  job: Pick<PlanJob, "kind" | "part" | "equipment">,
  catalogue: CataloguePart[],
): Facts {
  const s = norm(text).replace(/\s+/g, " ");
  const missing: string[] = [];
  let outcome: Facts["outcome"] = "unknown";
  const shortage = /\b(?:manque|pas|plus|sans|attente de|besoin de|rupture de|mauvaise) (?:de |d )?(?:(?:la|le|une?|du|les) )?(?:bonne |bon )?(?:piece|reference|materiel|composant)s?\b|\b(?:piece|reference) (?:manquante|indisponible|absente|introuvable)\b/;
  const unresolved = /\b(?:pas (?:encore )?(?:repare|termine|fini|resolu)|(?:fonctionne|marche|refroidit|tourne) (?:toujours )?(?:pas|plus))\b/;
  if (/client absent|personne sur place|personne n etait|ferme a mon arrivee|porte close|pas de reponse sur place/.test(s)) outcome = "client_absent";
  else if (/^(?:est ce que|peut etre)|^(?:reparee?|terminee?|reglee?|ca marche)\s*\?/.test(s)) outcome = "unknown";
  else if (shortage.test(s) && !/pas besoin de|aucune piece|sans piece a commander/.test(s)) outcome = "part_needed";
  else if (unresolved.test(s) || /pas repare|toujours en panne|non resolu|pas reussi|ne marche toujours pas|panne persiste|pas regle/.test(s)) outcome = "not_fixed";
  else if (/a commander|commander (un|une|le|la)|il (me )?faut (un|une|le|la) (?!devis|remplacement|retour|rendez)|pas dans (le|mon) (vehicule|camion)|en attente de piece|besoin d (un|une)/.test(s)) outcome = "part_needed";
  else if (/\b(?:depannage|intervention|travail|reparation|chantier) (?:fini|termine|acheve)e?\b|\b(?:tout|ca|elle|il) (?:refroidit|tourne|remarche)\b|repare|fonctionne|ca marche|c est bon|remis en (route|service)|tout est ok|essais ok|\bok\b|termine|regle|refroidit (bien|a nouveau)|remplacee?\b|changee?\b|ca refroidit\b/.test(s)) outcome = "fixed";

  const parts: Facts["parts"] = [];
  const byRef = new Map(catalogue.map((c) => [c.ref.toUpperCase(), c]));
  for (const m of text.matchAll(REF_RE)) {
    const c = byRef.get(m[1].toUpperCase());
    if (c && !parts.some((p) => p.ref === c.ref)) parts.push({ ref: c.ref, label: c.label, heard: m[0] });
    else if (!c) missing.push(`La référence « ${m[1]} » n'existe pas dans le catalogue : laquelle est-ce ?`);
  }
  // Replacement advice talks about the whole unit, not a part.
  const advice = s.match(/(remplacer|changer|renouveler)\s+(le|la|l|les|ce|cette|tout le|toute la)\s+([a-z -]{3,40}?)(\b(qui|car|parce|en fin|est|,|\.)|$)/);
  const unitWords = /(meuble|vitrine|armoire|chambre|machine|appareil|frigo|congelateur|groupe|installation|lave|four|cellule|tour|saladette|table|meuble froid|hotte)/;
  for (const [re, fam, word] of FAMILY_WORDS) {
    const m = s.match(re);
    if (!m || parts.some((p) => p.ref && byRef.get(p.ref)?.family === fam)) continue;
    // the expected part of this return visit is the obvious candidate
    if (job.part && byRef.get(job.part.ref)?.family === fam) { parts.push({ ref: job.part.ref, label: job.part.label, heard: m[0] }); continue; }
    const cands = catalogue.filter((c) => c.family === fam && (!c.brand || !job.equipment?.brand || c.brand === job.equipment.brand));
    if (cands.length === 1) parts.push({ ref: cands[0].ref, label: cands[0].label, heard: m[0] });
    else {
      parts.push({ label: word, heard: m[0] });
      missing.push(`Quelle référence exacte pour ${word === "recharge de fluide" ? "la recharge de fluide" : `le ${word}`} ?`);
    }
  }
  const minutesOnSite = parseMinutes(text);
  let replacementAdvised: Facts["replacementAdvised"];
  const declined = /(?:devis|remplacement) (?:refuse|inutile|annule)|\b(?:pas|aucune?|rien|sans|inutile|refuse|jamais|plus besoin)\b[^.!?]{0,50}\b(?:remplac\w*|chang\w*|devis|vieille|ancienne|fatiguee?|en fin de vie)\b/;
  const completed = /\b(?:ai|a|deja|ete) (?:deja )?(?:remplacee?|changee?)\b/;
  const target = s.match(/\b(armoire|vitrine|meuble|machine|hotte|appareil|chambre froide|frigo)\b(?: a cote)?/);
  const intent = /\b(?:a remplacer|a changer bientot|devis (?:de|pour) remplacement|(?:prevoir|envisager|conseiller|proposer) (?:un |le )?remplacement|(?:faut|faudrait|devrait|conseille de) (?:la|le|l) (?:remplacer|changer)|proposer un devis)\b/;
  const partOnly = !target && FAMILY_WORDS.some(([re]) => re.test(s));
  if (!declined.test(s) && !completed.test(s) && !partOnly && !/\?$/.test(s.trim())) {
    const what = advice && unitWords.test(advice[3]) ? advice[3].trim() : target?.[0] ?? job.equipment?.label ?? "l'équipement";
    if ((advice && unitWords.test(advice[3])) || intent.test(s)) {
      replacementAdvised = { what: what.replace("a cote", "à côté"), heard: text.slice(0, 300) };
    }
  }
  if (!replacementAdvised && !declined.test(s) && !completed.test(s) &&
      /\b(?:ancien|ancienne|vieux|vieille|fatiguee?|vetuste|en fin de vie)\b/.test(s)) {
    missing.push("Conseillez-vous de remplacer cet équipement ?");
  }
  let followUp: string | undefined;
  const f = s.match(/(repasser|revenir|rappeler|surveiller|retour) [^.]{0,60}/);
  if (f) followUp = f[0];

  if (outcome === "unknown") missing.push("La panne est-elle réglée ?");
  if (outcome === "part_needed" && parts.length === 0) missing.push("Quelle pièce ?");
  if (outcome === "fixed" && minutesOnSite === undefined) missing.push("Combien de temps êtes-vous resté sur place ?");
  return { outcome, parts, ...(minutesOnSite !== undefined ? { minutesOnSite } : {}), ...(replacementAdvised ? { replacementAdvised } : {}), ...(followUp ? { followUp } : {}), missing: [...new Set(missing)] };
}

/** Keep only part references that exist in the catalogue; anything else becomes a question. */
export function checkFacts(f: Facts, catalogue: CataloguePart[]): Facts {
  const refs = new Set(catalogue.map((c) => c.ref));
  const missing = [...f.missing];
  const parts = f.parts.map((p) => {
    if (p.ref && !refs.has(p.ref)) {
      missing.push(`La référence « ${p.ref} » n'existe pas dans le catalogue : laquelle est-ce ?`);
      return { label: p.label, heard: p.heard };
    }
    return p;
  });
  if (f.outcome === "part_needed" && !parts.some((p) => p.ref) && !missing.some((m) => m.startsWith("Quelle pièce") || m.startsWith("Quelle référence")))
    missing.push("Quelle pièce ?");
  return { ...f, parts, missing: [...new Set(missing)] };
}

// ---------- proposals ----------
const OWNERS: Record<Agency, Record<string, { role: string; name: string }>> = {
  Gennevilliers: {
    dispatch: { role: "Planification", name: "Planning Île-de-France" },
    billing: { role: "Facturation", name: "Facturation Île-de-France" },
    sales: { role: "Devis", name: "Administration des ventes" },
    parts: { role: "Magasin", name: "Magasin de Gennevilliers" },
    warranty: { role: "Achats et garanties", name: "Achats" },
    office: { role: "Service client", name: "Service client" },
  },
  "Vénissieux": {
    dispatch: { role: "Planification", name: "Planning Lyon" },
    billing: { role: "Facturation", name: "Comptabilité agence Lyon" },
    sales: { role: "Devis", name: "Commercial Lyon" },
    parts: { role: "Magasin", name: "Magasin de Vénissieux" },
    warranty: { role: "Achats et garanties", name: "Achats" },
    office: { role: "Service client", name: "Service client Lyon" },
  },
};
export const RULES = {
  already_done: { id: "R-RETOUR-FAIT", text: "Un retour planifié dont la pièce a déjà été posée et la panne résolue après la visite d'origine ne doit pas être fait deux fois. À confirmer avec le client." },
  part_on_shelf: { id: "R-PIECE-EN-STOCK", text: "Si la pièce attendue est au magasin de l'agence, le retour peut être planifié tout de suite." },
  part_missing: { id: "R-PIECE-ABSENTE", text: "Pièce à zéro au magasin de l'agence et dans le véhicule : commander avant de planifier." },
  contract_expired: { id: "R-CONTRAT-ECHU", text: "Une visite contractuelle sur un contrat qui n'est plus actif doit être confirmée ou facturée." },
  invoice: { id: "R-FACTURE-2026", text: "Grille 2026 hors contrat : déplacement forfaitaire, main-d'œuvre par demi-heure entamée (1 h minimum), pièces au prix catalogue. Un retour ne refacture jamais le déplacement." },
  invoice_block: { id: "R-CONTRAT-COUVERTURE", text: "Tous les contrats couvrent le déplacement ; Confort et Premium couvrent la main-d'œuvre ; Premium couvre aussi les pièces. Un retour ne refacture jamais le déplacement." },
  close: { id: "R-CLOTURE", text: "Panne réglée selon le technicien : l'intervention peut être clôturée." },
  quote: { id: "R-DEVIS-REMPLACEMENT", text: "Quand le technicien conseille de remplacer l'équipement, un devis est préparé pour le client." },
  order: { id: "R-COMMANDE-PIECE", text: "Pièce nécessaire et identifiée dans le catalogue : réserver au magasin ou commander." },
  warranty: { id: "R-GARANTIE", text: "Pièce sous garantie fabricant (durée selon la marque, hors consommables) : réclamation dans les 60 jours, prix d'achat + 65 € HT de main-d'œuvre." },
  absent: { id: "R-CLIENT-ABSENT", text: "Client absent : un client hors contrat paie le déplacement, un client sous contrat ne paie rien." },
  missing: { id: "R-NE-PAS-INVENTER", text: "Une valeur qui n'a pas été entendue n'est jamais inventée : on pose la question." },
} as const;

/** Proposals that come straight from the plan checks, before any note. */
export function proposalsFromChecks(job: PlanJob): ProposalDraft[] {
  const o = OWNERS[job.agency];
  const out: ProposalDraft[] = [];
  for (const c of job.checks) {
    if (c.kind === "already_done") {
      out.push({
        kind: "cancel_visit", title: "Annuler ce retour", why: c.detail, rule: RULES.already_done, evidence: c.evidence,
        needsApproval: true, owner: o.dispatch,
      });
      out.push({
        kind: "customer_message", title: "Prévenir le client", why: "Le client confirme que l'appareil fonctionne avant que le retour soit annulé.",
        rule: RULES.already_done, evidence: c.evidence.slice(0, 2), needsApproval: true, owner: o.office,
        message: `Bonjour, ici Brévane. Notre technicien devait repasser chez ${job.client.name} le ${frDay(job.date)} pour ${job.part ? `le ${job.part.label.toLowerCase()}` : "votre équipement"}. Nos dossiers indiquent que la réparation a déjà été faite. Pouvez-vous nous confirmer que tout fonctionne ? Si oui, nous annulons ce passage. Merci !`,
      });
    }
    if (c.kind === "part_on_shelf" && job.part) out.push({
      kind: "order_part", title: "Sortir la pièce du magasin", why: c.detail, rule: RULES.part_on_shelf, evidence: c.evidence,
      needsApproval: false, owner: o.parts,
    });
    if (c.kind === "part_missing" && job.part) out.push({
      kind: "order_part", title: `Commander ${job.part.label}`, why: c.detail, rule: RULES.part_missing, evidence: c.evidence,
      needsApproval: true, owner: o.parts,
    });
    if (c.kind === "contract_expired") out.push({
      kind: "customer_message", title: "Proposer le renouvellement", why: c.detail, rule: RULES.contract_expired, evidence: c.evidence,
      needsApproval: true, owner: o.office,
      message: `Bonjour, ici Brévane. Votre contrat de maintenance n'est plus actif. Souhaitez-vous le renouveler avant notre visite du ${frDay(job.date)} ?`,
    });
  }
  return out;
}

const DAYS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export function frDay(iso: string): string {
  const d = new Date(iso.slice(0, 10) + "T12:00:00Z");
  const n = d.getUTCDate();
  return `${DAYS[d.getUTCDay()]} ${n === 1 ? "1er" : n} ${MONTHS[d.getUTCMonth()]}`;
}

/** Proposals from what was read in a technician's note. Rules decide; nothing here comes from the model. */
export function proposalsFromFacts(job: PlanJob, ctx: ThreadCtx, facts: Facts, catalogue: CataloguePart[], noteEvidence: Evidence): ProposalDraft[] {
  const o = OWNERS[job.agency];
  const out: ProposalDraft[] = [];
  const byRef = new Map(catalogue.map((c) => [c.ref, c]));
  const contract = ctx.contract && job.contract ? { plan: ctx.contract.plan, active: ctx.contract.active } : null;
  const contractEv: Evidence[] = ctx.contract ? [{ file: "contrats_maintenance", rowId: ctx.contract.id, quote: `${ctx.contract.plan}, ${ctx.contract.status}` }] : [];
  if (facts.missing.some(q => q.includes("catalogue"))) return [];
  const knownParts = facts.parts.filter((p) => p.ref && byRef.get(p.ref));
  const unknownParts = facts.parts.filter((p) => !p.ref);

  const previous = job.checks.find(c => c.kind === "already_done")?.evidence.find(e => e.file.startsWith("factures"));
  const duplicate = previous && ((facts.outcome === "fixed" && !knownParts.length) || knownParts.some(p => p.ref === job.part?.ref));
  if (duplicate) {
    out.push({
      kind: "block_invoice", title: `Déjà facturé sur ${previous.rowId}`,
      why: "Ne pas facturer une deuxième fois. Confirmer le retour avec le client.",
      rule: RULES.already_done, evidence: [previous, noteEvidence], needsApproval: false, owner: o.billing,
    });
  } else if (facts.outcome === "fixed") {
    out.push({ kind: "close_job", title: "Clôturer l'intervention", why: "Le technicien dit que la panne est réglée.", rule: RULES.close, evidence: [noteEvidence], needsApproval: false, owner: o.dispatch });
    const minutesKnown = facts.minutesOnSite !== undefined;
    const labourCovered = contract?.active && (contract.plan === "Confort" || contract.plan === "Premium" || job.kind === "revisite");
    // Never invent: an invoice needs every priced value (duration unless covered, part references).
    if (unknownParts.length === 0 && (minutesKnown || labourCovered)) {
      const price = priceVisit({
        agency: job.agency, kind: job.kind, contract, minutes: facts.minutesOnSite ?? 60,
        parts: knownParts.map((p) => ({ ref: p.ref!, label: byRef.get(p.ref!)!.label, qty: 1, sellHt: byRef.get(p.ref!)!.sellHt ?? 0 })),
      });
      const partsEv: Evidence[] = knownParts.map((p) => ({ file: "catalogue_pieces", rowId: p.ref!, quote: `${byRef.get(p.ref!)!.label} : ${eur(byRef.get(p.ref!)!.sellHt ?? 0)} HT` }));
      if (price.covered.length && price.naiveTotalHt > price.totalHt) {
        out.push({
          kind: "block_invoice",
          title: `Facture corrigée : ${eur(price.totalHt)} au lieu de ${eur(price.naiveTotalHt)}`,
          why: `Une facture au tarif aurait compté ${eur(price.naiveTotalHt)} HT. ${[...new Set(price.covered)].join(". ")}. Montant correct : ${eur(price.totalHt)} HT.`,
          rule: contract ? RULES.invoice_block : RULES.invoice, evidence: [noteEvidence, ...contractEv, ...partsEv],
          needsApproval: true, owner: o.billing, lines: price.lines, amountHt: price.totalHt,
        });
      } else {
        out.push({
          kind: "draft_invoice", title: `Facture prête : ${eur(price.totalHt)} HT`, why: "Tarif 2026 hors contrat, durée et pièces dites par le technicien.",
          rule: RULES.invoice, evidence: [noteEvidence, ...partsEv], needsApproval: true, owner: o.billing, lines: price.lines, amountHt: price.totalHt,
        });
      }
    }
    // Manufacturer warranty on a fitted part
    for (const p of knownParts) {
      const c = byRef.get(p.ref!)!;
      const w = warranty(c, ctx.equipment?.brand, ctx.equipment?.commissioned, job.date);
      if (w.eligible) out.push({
        kind: "warranty_claim", title: `Réclamer la garantie ${ctx.equipment?.brand} : ${eur(w.amountHt)}`,
        why: `${c.label} sous garantie jusqu'au ${frDay(w.until)}. À envoyer avant le ${frDay(w.claimBy)}.`,
        rule: RULES.warranty, evidence: [noteEvidence, { file: "parc_equipements", rowId: ctx.equipment!.id, quote: `Mis en service le ${ctx.equipment!.commissioned}` }],
        needsApproval: true, owner: o.warranty, amountHt: w.amountHt,
      });
    }
  }
  if (facts.outcome === "part_needed") for (const p of knownParts) {
    const c = byRef.get(p.ref!)!;
    const local = c.stock[job.agency] ?? 0;
    out.push({
      kind: "order_part", title: local > 0 ? `Réserver ${c.label} au magasin` : `Commander ${c.label}`,
      why: local > 0 ? `${local} en stock à ${job.agency} : le retour peut être planifié tout de suite.` : `Aucune en stock à ${job.agency}.`,
      rule: RULES.order, evidence: [noteEvidence, { file: "stock_magasins", rowId: c.ref, quote: `Gennevilliers ${c.stock.Gennevilliers}, Vénissieux ${c.stock["Vénissieux"]}` }],
      needsApproval: local <= 0, owner: o.parts,
    });
  }
  if (!duplicate && facts.outcome === "client_absent") {
    const price = priceVisit({ agency: job.agency, kind: job.kind, contract, minutes: 0, parts: [], clientAbsent: true });
    if (price.totalHt > 0) out.push({
      kind: "draft_invoice", title: `Déplacement à facturer : ${eur(price.totalHt)} HT`, why: "Client hors contrat absent au rendez-vous.",
      rule: RULES.absent, evidence: [noteEvidence], needsApproval: true, owner: o.billing, lines: price.lines, amountHt: price.totalHt,
    });
    out.push({
      kind: "customer_message", title: "Proposer un nouveau rendez-vous", why: "Le technicien n'a trouvé personne sur place." + (price.totalHt === 0 ? " Rien à facturer." : ""),
      rule: RULES.absent, evidence: [noteEvidence, ...contractEv], needsApproval: true, owner: o.office,
      message: `Bonjour, ici Brévane. Notre technicien est passé chez ${job.client.name} aujourd'hui mais n'a trouvé personne. Quel créneau vous conviendrait pour repasser ?`,
    });
  }
  const quotedEquipment = facts.replacementAdvised?.what.includes("à côté") ? null : ctx.equipment;
  if (facts.replacementAdvised) out.push({
    kind: "draft_quote", title: `Préparer un devis : remplacement ${facts.replacementAdvised.what}`,
    why: `Le technicien conseille de remplacer ${facts.replacementAdvised.what}` + (quotedEquipment?.commissioned ? ` (mis en service en ${quotedEquipment.commissioned.match(/\d{4}/)?.[0]}).` : ".") + " Montant à chiffrer par le commercial.",
    rule: RULES.quote, evidence: [noteEvidence, ...(quotedEquipment ? [{ file: "parc_equipements", rowId: quotedEquipment.id, quote: `${quotedEquipment.type} ${quotedEquipment.brand}` }] : [])],
    needsApproval: true, owner: o.sales,
  });
  return out;
}
