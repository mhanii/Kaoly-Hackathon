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
  new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR" }).format(n).replace(/\u202f/g, " ");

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
  const tier = plan === "Confort" ? "Comfort" : plan === "Essentiel" ? "Essential" : plan;
  const isReturn = i.kind === "revisite";
  const lines: Line[] = [];
  const covered: string[] = [];
  const add = (label: string, qty: number, unitHt: number, coveredBy?: string) => {
    lines.push({ label, qty, unitHt: round2(unitHt), totalHt: coveredBy ? 0 : round2(qty * unitHt), ...(coveredBy ? { coveredBy } : {}) });
    if (coveredBy) covered.push(coveredBy);
  };
  if (i.clientAbsent) {
    add(`Travel · ${r.label}`, 1, r.travel, plan ? `${tier}: customer absent, no charge` : isReturn ? "Return visit: never charge for travel twice" : undefined);
  } else {
    // Travel: included in every plan; a return trip is never billed again.
    add(`Travel · ${r.label}`, 1, r.travel,
      isReturn ? "Return visit: never charge for travel twice" : plan ? `${tier}: travel included` : undefined);
    // Labour: Confort and Premium include it; on a return, only out-of-contract customers pay it.
    const h = billableHours(i.minutes);
    add(`Labour (${h} h)`, h, r.hour,
      plan === "Confort" || plan === "Premium" ? `${tier}: labour included`
        : isReturn && plan ? `${tier}: return labour included` : undefined);
    // Parts: only Premium includes them.
    for (const p of i.parts) add(p.label, p.qty, p.sellHt, plan === "Premium" ? "Premium: parts included" : undefined);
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
  if (CONSUMABLE_FAMILIES.includes(part.family)) return { eligible: false, reason: "Consumables are excluded from warranty" };
  const months = brand ? WARRANTY_MONTHS[brand] : undefined;
  if (!months) return { eligible: false, reason: "Unknown manufacturer" };
  if (!commissioned) return { eligible: false, reason: "Commissioning date unknown" };
  const until = addMonths(commissioned, months);
  if (replacedOn.slice(0, 10) > until) return { eligible: false, reason: `${brand} warranty expired after ${months} months` };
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
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email masked]")
    .replace(/(\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}/g, "[phone masked]");
}

// ---------- English and French rules reader (used when the AI is unavailable) ----------
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’]/g, " ");
const WORD_NUM: Record<string, number> = {
  one:1, two:2, three:3, four:4, five:5, ten:10, fifteen:15, twenty:20, thirty:30, "forty-five":45, ninety:90, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, douze: 12, quinze: 15,
  vingt: 20, "vingt-cinq": 25, trente: 30, quarante: 40, "quarante-cinq": 45, cinquante: 50, soixante: 60, "quatre-vingt-dix": 90,
};
const FAMILY_WORDS: [RegExp, string, string][] = [
  [/compresseur|compressor/, "COMP", "compressor"],
  [/ventilateur (d |de l )?evaporateur|ventilo (d )?evap|evaporator fan/, "VEVAP", "evaporator fan"],
  [/ventilateur (du |de )?condenseur|ventilo (du )?condenseur|condenser fan/, "VCOND", "condenser fan"],
  [/regulateur|carte (de commande|electronique|mere)|controller|control board/, "REGUL", "controller / control board"],
  [/sonde|temperature probe/, "SONDE", "temperature probe"],
  [/thermostat/, "THERM", "thermostat"],
  [/joint|door seal/, "JOINT", "door seal"],
  [/resistance de degivrage|resistance degivrage|defrost heater/, "RESIS", "defrost heater"],
  [/detendeur|expansion valve/, "DETEN", "expansion valve"],
  [/filtre|filter drier/, "FILTR", "filter drier"],
  [/fluide|gaz|recharge|r404|r134|r290|r452|refrigerant/, "FLUID", "refrigerant"],
  [/pompe|drain pump/, "POMPE", "drain pump"],
  [/electrovanne|electro-vanne|water inlet valve/, "ELECV", "water inlet valve"],
  [/contacteur|relais|contactor|relay/, "CONTA", "contactor / relay"],
  [/condensateur|capacitor/, "CONDO", "capacitor"],
  [/bras de (lavage|rincage)|wash arm/, "BRAS", "wash arm"],
  [/surchauffeur|chaudiere|booster heater/, "SURCH", "booster heater"],
  [/generateur de vapeur|resistance (du )?four|steam generator/, "GENVA", "steam generator"],
  [/charniere|ferme-porte|ferme porte|hinge|door closer/, "CHARN", "hinge / door closer"],
  [/moteur d extraction|moteur extraction|extractor motor/, "MOTEX", "extractor motor"],
];
const REF_RE = /\b([A-Z]{2,12}-(?:[A-Z]{2,10}-)?\d{2,8})\b/gi;

export function parseMinutes(t: string): number | undefined {
  const s = norm(t).replace(/\s+/g, " ");
  let m = s.match(/(\d+)\s*h\s*(\d{1,2})?\b/);
  if (m) return Number(m[1]) * 60 + (m[2] ? Number(m[2]) : 0);
  m = s.match(/(\d+)\s*(min|minutes|mn)\b/);
  if (m) return Number(m[1]);
  if (/trois quarts? d heure/.test(s)) return 45;

  if (/half an hour|demi-heure|demi heure/.test(s)) return 30;
  if (/quart d heure/.test(s)) return 15;
  m = s.match(/\b([a-z-]+|\d+)\s+(?:heures?|hours?)(\s+(?:et demie?|trente|30|and a half))?\b/);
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
  if (/customer (?:absent|not (?:there|home))|client absent|personne sur place|personne n etait|ferme a mon arrivee|porte close|pas de reponse sur place/.test(s)) outcome = "client_absent";
  else if (/^(?:fixed|repaired|resolved)\s*\?|^(?:est ce que|peut etre)|^(?:reparee?|terminee?|reglee?|ca marche)\s*\?/.test(s)) outcome = "unknown";
  else if (/\b(?:need(?:s)? (?:to order )?(?:a |the )?part|missing part|part (?:unavailable|missing|needed)|out of stock)\b/.test(s)) outcome = "part_needed";
  else if (/\b(?:not (?:yet )?(?:fixed|repaired|working|resolved|cooling)|still (?:broken|leaking)|could(?: not|n t) (?:repair|fix)|unresolved)\b/.test(s)) outcome="not_fixed";
  else if (/\b(?:fixed|repaired|resolved|working now|everything works|tests passed)\b/.test(s)) outcome="fixed";
  else if (shortage.test(s) && !/pas besoin de|aucune piece|sans piece a commander/.test(s)) outcome = "part_needed";
  else if (unresolved.test(s) || /pas repare|toujours en panne|non resolu|pas reussi|ne marche toujours pas|panne persiste|pas regle/.test(s)) outcome = "not_fixed";
  else if (/a commander|commander (un|une|le|la)|il (me )?faut (un|une|le|la) (?!devis|remplacement|retour|rendez)|pas dans (le|mon) (vehicule|camion)|en attente de piece|besoin d (un|une)/.test(s)) outcome = "part_needed";
  else if (/\b(?:depannage|intervention|travail|reparation|chantier) (?:fini|termine|acheve)e?\b|\b(?:tout|ca|elle|il) (?:refroidit|tourne|remarche)\b|repare|fonctionne|ca marche|c est bon|remis en (route|service)|tout est ok|essais ok|\bok\b|termine|regle|refroidit (bien|a nouveau)|remplacee?\b|changee?\b|ca refroidit\b/.test(s)) outcome = "fixed";

  const parts: Facts["parts"] = [];
  const byRef = new Map(catalogue.map((c) => [c.ref.toUpperCase(), c]));
  for (const m of text.matchAll(REF_RE)) {
    const c = byRef.get(m[1].toUpperCase());
    if (c && !parts.some((p) => p.ref === c.ref)) parts.push({ ref: c.ref, label: c.label, heard: m[0] });
    else if (!c) missing.push(`Reference ${m[1]} is not in the catalogue. What is the correct reference?`);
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
      missing.push(`Which part reference for the ${word}?`);
    }
  }
  const minutesOnSite = parseMinutes(text);
  let replacementAdvised: Facts["replacementAdvised"];
  const declined = /(?:do not|don t|no need to|declined|refused|without) [^.!?]{0,40}(?:replac|quote)|(?:devis|remplacement) (?:refuse|inutile|annule)|\b(?:pas|aucune?|rien|sans|inutile|refuse|jamais|plus besoin)\b[^.!?]{0,50}\b(?:remplac\w*|chang\w*|devis|vieille|ancienne|fatiguee?|en fin de vie)\b/;
  const completed = /\b(?:ai|a|deja|ete) (?:deja )?(?:remplacee?|changee?)\b/;
  const target = s.match(/\b(cabinet|freezer|fridge|unit|equipment|oven|cold room|armoire|vitrine|meuble|machine|hotte|appareil|chambre froide|frigo)\b(?: a cote)?/);
  const intent = /\b(?:recommend replacing|recommend replacement|needs replacing|should replace|draft a quote for the old|a remplacer|a changer bientot|devis (?:de|pour) remplacement|(?:prevoir|envisager|conseiller|proposer) (?:un |le )?remplacement|(?:faut|faudrait|devrait|conseille de) (?:la|le|l) (?:remplacer|changer)|proposer un devis)\b/;
  const partOnly = !target && FAMILY_WORDS.some(([re]) => re.test(s));
  if (!declined.test(s) && !completed.test(s) && !partOnly && !/\?$/.test(s.trim())) {
    const what = advice && unitWords.test(advice[3]) ? advice[3].trim() : target?.[0] ?? job.equipment?.label ?? "the equipment";
    if ((advice && unitWords.test(advice[3])) || intent.test(s)) {
      const units: Record<string,string> = {armoire:"cabinet", vitrine:"display fridge", meuble:"cabinet", hotte:"extractor hood", appareil:"unit", "chambre froide":"cold room", frigo:"fridge", four:"oven", congelateur:"freezer", groupe:"condensing unit", cellule:"blast chiller", saladette:"prep counter"};
      const unit = what.replace(" a cote", "");
      replacementAdvised = { what: (units[unit] ?? unit) + (what.includes("a cote")?" next to it":""), heard: text.slice(0, 300) };
    }
  }
  if (!replacementAdvised && !declined.test(s) && !completed.test(s) &&
      /\b(?:ancien|ancienne|vieux|vieille|fatiguee?|vetuste|en fin de vie)\b/.test(s)) {
    missing.push("Do you recommend replacing this unit?");
  }
  let followUp: string | undefined;
  const f = s.match(/(repasser|revenir|rappeler|surveiller|retour|return visit|call back|monitor)\b/);
  if (f) followUp = ({repasser:"return visit",revenir:"return visit",rappeler:"call back",surveiller:"monitor",retour:"return visit"} as Record<string,string>)[f[0]] ?? f[0];

  if (outcome === "unknown") missing.push("Is the fault fixed?");
  if (outcome === "part_needed" && parts.length === 0) missing.push("Which part?");
  if (outcome === "fixed" && minutesOnSite === undefined) missing.push("How long were you on site?");
  return { outcome, parts, ...(minutesOnSite !== undefined ? { minutesOnSite } : {}), ...(replacementAdvised ? { replacementAdvised } : {}), ...(followUp ? { followUp } : {}), missing: [...new Set(missing)] };
}

/** Keep only part references that exist in the catalogue; anything else becomes a question. */
export function checkFacts(f: Facts, catalogue: CataloguePart[]): Facts {
  const refs = new Set(catalogue.map((c) => c.ref));
  const missing = [...f.missing];
  const parts = f.parts.map((p) => {
    if (p.ref && !refs.has(p.ref)) {
      missing.push(`Reference ${p.ref} is not in the catalogue. What is the correct reference?`);
      return { label: p.label, heard: p.heard };
    }
    return p;
  });
  if (f.outcome === "part_needed" && !parts.some((p) => p.ref) && !missing.some((m) => m.startsWith("Which part")))
    missing.push("Which part?");
  return { ...f, parts, missing: [...new Set(missing)] };
}

// ---------- proposals ----------
const OWNERS: Record<Agency, Record<string, { role: string; name: string }>> = {
  Gennevilliers: {
    dispatch: { role: "Dispatch", name: "Paris dispatch" },
    billing: { role: "Billing", name: "Paris accounting" },
    sales: { role: "Quotes", name: "Paris sales" },
    parts: { role: "Warehouse", name: "Warehouse · Gennevilliers" },
    warranty: { role: "Procurement and warranties", name: "Purchasing" },
    office: { role: "Customer care", name: "Customer care" },
  },
  "Vénissieux": {
    dispatch: { role: "Dispatch", name: "Lyon dispatch" },
    billing: { role: "Billing", name: "Lyon accounting" },
    sales: { role: "Quotes", name: "Lyon sales" },
    parts: { role: "Warehouse", name: "Warehouse · Vénissieux" },
    warranty: { role: "Procurement and warranties", name: "Purchasing" },
    office: { role: "Customer care", name: "Lyon customer care" },
  },
};
export const RULES = {
  already_done: { id: "R-RETOUR-FAIT", text: "If the part was fitted and the fault resolved after the original visit, confirm with the customer before cancelling the return." },
  part_on_shelf: { id: "R-PIECE-EN-STOCK", text: "Schedule a return once the part is in the branch warehouse." },
  part_missing: { id: "R-PIECE-ABSENTE", text: "If neither warehouse nor van has the part, order it before scheduling a return." },
  contract_expired: { id: "R-CONTRAT-ECHU", text: "Confirm or bill the visit if the contract is no longer active." },
  invoice: { id: "R-FACTURE-2026", text: "2026 rates without a contract: fixed travel charge, labour rounded up to half hours (one hour minimum), parts at catalogue prices. Never bill travel twice." },
  invoice_block: { id: "R-CONTRAT-COUVERTURE", text: "All plans cover travel and return labour. Comfort and Premium cover initial labour. Premium also includes parts. Never bill travel twice." },
  close: { id: "R-CLOTURE", text: "Close the job when the technician confirms the fault is fixed." },
  quote: { id: "R-DEVIS-REMPLACEMENT", text: "Draft a quote when the technician recommends replacing the unit." },
  order: { id: "R-COMMANDE-PIECE", text: "Reserve or order the required part once the catalogue reference is confirmed." },
  warranty: { id: "R-GARANTIE", text: "File within 60 days for eligible parts under manufacturer warranty. Claim purchase cost plus €65 labour excl. VAT. Consumables excluded." },
  absent: { id: "R-CLIENT-ABSENT", text: "If the customer is absent, charge travel only if there is no contract." },
  missing: { id: "R-NE-PAS-INVENTER", text: "Ask for missing details. Never invent values." },
} as const;

/** Proposals that come straight from the plan checks, before any note. */
export function proposalsFromChecks(job: PlanJob): ProposalDraft[] {
  const o = OWNERS[job.agency];
  const out: ProposalDraft[] = [];
  for (const c of job.checks) {
    if (c.kind === "already_done") {
      out.push({
        kind: "cancel_visit", title: "Cancel this return visit", why: c.detail, rule: RULES.already_done, evidence: c.evidence,
        needsApproval: true, owner: o.dispatch,
      });
      out.push({
        kind: "customer_message", title: "Contact the customer", why: "Confirm the unit works before cancelling the return visit.",
        rule: RULES.already_done, evidence: c.evidence.slice(0, 2), needsApproval: true, owner: o.office,
        message: `Hello, this is Brévane. We scheduled a return visit to ${job.client.name} on ${displayDay(job.date)} for ${job.part?.label ?? "your equipment"}. Our records show the repair is complete. Could you confirm everything works so we can cancel the visit? Thank you.`,
      });
    }
    if (c.kind === "part_on_shelf" && job.part) out.push({
      kind: "order_part", title: "Collect the part from the warehouse", why: c.detail, rule: RULES.part_on_shelf, evidence: c.evidence,
      needsApproval: false, owner: o.parts,
    });
    if (c.kind === "part_missing" && job.part) out.push({
      kind: "order_part", title: `Order ${job.part.label}`, why: c.detail, rule: RULES.part_missing, evidence: c.evidence,
      needsApproval: true, owner: o.parts,
    });
    if (c.kind === "contract_expired") out.push({
      kind: "customer_message", title: "Offer to renew the contract", why: c.detail, rule: RULES.contract_expired, evidence: c.evidence,
      needsApproval: true, owner: o.office,
      message: `Hello, this is Brévane. Your maintenance contract has expired. Would you like to renew before our visit on ${displayDay(job.date)}?`,
    });
  }
  return out;
}

const dateFormat = new Intl.DateTimeFormat("en-GB", {day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
export function displayDay(iso:string) { return dateFormat.format(new Date(iso.slice(0,10))); }

/** Proposals from what was read in a technician's note. Rules decide; nothing here comes from the model. */
export function proposalsFromFacts(job: PlanJob, ctx: ThreadCtx, facts: Facts, catalogue: CataloguePart[], noteEvidence: Evidence): ProposalDraft[] {
  const o = OWNERS[job.agency];
  const out: ProposalDraft[] = [];
  const byRef = new Map(catalogue.map((c) => [c.ref, c]));
  const contract = ctx.contract && job.contract ? { plan: ctx.contract.plan, active: ctx.contract.active } : null;
  const contractEv: Evidence[] = ctx.contract ? [{ file: "contrats_maintenance", rowId: ctx.contract.id, quote: `${ctx.contract.plan === "Confort" ? "Comfort" : ctx.contract.plan === "Essentiel" ? "Essential" : ctx.contract.plan}, ${ctx.contract.status}` }] : [];
  if (facts.missing.some(q => q.includes("catalogue"))) return [];
  const knownParts = facts.parts.filter((p) => p.ref && byRef.get(p.ref));
  const unknownParts = facts.parts.filter((p) => !p.ref);

  const previous = job.checks.find(c => c.kind === "already_done")?.evidence.find(e => e.file.startsWith("factures"));
  const duplicate = previous && ((facts.outcome === "fixed" && !knownParts.length) || knownParts.some(p => p.ref === job.part?.ref));
  if (duplicate) {
    out.push({
      kind: "block_invoice", title: `Already billed on ${previous.rowId}`,
      why: "Do not bill twice. Confirm the return with the customer.",
      rule: RULES.already_done, evidence: [previous, noteEvidence], needsApproval: false, owner: o.billing,
    });
  } else if (facts.outcome === "fixed") {
    out.push({ kind: "close_job", title: "Close the job", why: "The technician reports the fault is fixed.", rule: RULES.close, evidence: [noteEvidence], needsApproval: false, owner: o.dispatch });
    const minutesKnown = facts.minutesOnSite !== undefined;
    const labourCovered = contract?.active && (contract.plan === "Confort" || contract.plan === "Premium" || job.kind === "revisite");
    // Never invent: an invoice needs every priced value (duration unless covered, part references).
    if (unknownParts.length === 0 && (minutesKnown || labourCovered)) {
      const price = priceVisit({
        agency: job.agency, kind: job.kind, contract, minutes: facts.minutesOnSite ?? 60,
        parts: knownParts.map((p) => ({ ref: p.ref!, label: byRef.get(p.ref!)!.label, qty: 1, sellHt: byRef.get(p.ref!)!.sellHt ?? 0 })),
      });
      const partsEv: Evidence[] = knownParts.map((p) => ({ file: "catalogue_pieces", rowId: p.ref!, quote: `${byRef.get(p.ref!)!.label} : ${eur(byRef.get(p.ref!)!.sellHt ?? 0)} excl. VAT` }));
      if (price.covered.length && price.naiveTotalHt > price.totalHt) {
        out.push({
          kind: "block_invoice",
          title: `Corrected invoice: ${eur(price.totalHt)} instead of ${eur(price.naiveTotalHt)}`,
          why: `Standard rates would have billed ${eur(price.naiveTotalHt)} excl. VAT. ${[...new Set(price.covered)].join(". ")}. Correct total: ${eur(price.totalHt)} excl. VAT.`,
          rule: contract ? RULES.invoice_block : RULES.invoice, evidence: [noteEvidence, ...contractEv, ...partsEv],
          needsApproval: true, owner: o.billing, lines: price.lines, amountHt: price.totalHt,
        });
      } else {
        out.push({
          kind: "draft_invoice", title: `Draft invoice: ${eur(price.totalHt)} excl. VAT`, why: "2026 rates without a contract. Time and parts from the technician’s note.",
          rule: RULES.invoice, evidence: [noteEvidence, ...partsEv], needsApproval: true, owner: o.billing, lines: price.lines, amountHt: price.totalHt,
        });
      }
    }
    // Manufacturer warranty on a fitted part
    for (const p of knownParts) {
      const c = byRef.get(p.ref!)!;
      const w = warranty(c, ctx.equipment?.brand, ctx.equipment?.commissioned, job.date);
      if (w.eligible) out.push({
        kind: "warranty_claim", title: `${ctx.equipment?.brand} warranty claim: ${eur(w.amountHt)}`,
        why: `${c.label} covered until ${displayDay(w.until)}. Submit by ${displayDay(w.claimBy)}.`,
        rule: RULES.warranty, evidence: [noteEvidence, { file: "parc_equipements", rowId: ctx.equipment!.id, quote: `Commissioned ${displayDay(ctx.equipment!.commissioned!)}` }],
        needsApproval: true, owner: o.warranty, amountHt: w.amountHt,
      });
    }
  }
  if (facts.outcome === "part_needed") for (const p of knownParts) {
    const c = byRef.get(p.ref!)!;
    const local = c.stock[job.agency] ?? 0;
    out.push({
      kind: "order_part", title: local > 0 ? `Reserve ${c.label} at the warehouse` : `Order ${c.label}`,
      why: local > 0 ? `${local} in stock at ${job.agency}. The return can be scheduled now.` : `Out of stock at ${job.agency}.`,
      rule: RULES.order, evidence: [noteEvidence, { file: "stock_magasins", rowId: c.ref, quote: `Gennevilliers ${c.stock.Gennevilliers}, Vénissieux ${c.stock["Vénissieux"]}` }],
      needsApproval: local <= 0, owner: o.parts,
    });
  }
  if (!duplicate && facts.outcome === "client_absent") {
    const price = priceVisit({ agency: job.agency, kind: job.kind, contract, minutes: 0, parts: [], clientAbsent: true });
    if (price.totalHt > 0) out.push({
      kind: "draft_invoice", title: `Travel charge: ${eur(price.totalHt)} excl. VAT`, why: "Customer absent, no active contract.",
      rule: RULES.absent, evidence: [noteEvidence], needsApproval: true, owner: o.billing, lines: price.lines, amountHt: price.totalHt,
    });
    out.push({
      kind: "customer_message", title: "Offer another appointment", why: "The technician found nobody on site." + (price.totalHt === 0 ? " No charge." : ""),
      rule: RULES.absent, evidence: [noteEvidence, ...contractEv], needsApproval: true, owner: o.office,
      message: `Hello, this is Brévane. Our technician visited ${job.client.name} today but nobody was there. When would be convenient for another visit?`,
    });
  }
  const quotedEquipment = facts.replacementAdvised?.what.includes("next to it") ? null : ctx.equipment;
  if (facts.replacementAdvised) out.push({
    kind: "draft_quote", title: `Draft a replacement quote for ${facts.replacementAdvised.what}`,
    why: `The technician recommends replacing ${facts.replacementAdvised.what}` + (quotedEquipment?.commissioned ? ` (commissioned in ${quotedEquipment.commissioned.match(/\d{4}/)?.[0]}).` : ".") + " Sales to confirm pricing.",
    rule: RULES.quote, evidence: [noteEvidence, ...(quotedEquipment ? [{ file: "parc_equipements", rowId: quotedEquipment.id, quote: `${quotedEquipment.type} ${quotedEquipment.brand}` }] : [])],
    needsApproval: true, owner: o.sales,
  });
  return out;
}
