import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { MaskResult, Replacement, PrivacyView, Run, TokenKind } from "./index.ts";

type Known = { surnames?: string[]; clients: string[]; persons: string[]; firstNames: string[]; blockedEmails: string[]; blockedPhones: string[] };
type State = { map: Map<string, string>; real: Map<string, string>; counts: Record<string, number>; exchanges: { seen: string; shown: string; masked: number; at: number }[]; at: number };

const G = globalThis as unknown as { __privRuns?: Map<string, State>; __privKnown?: Compiled };
const runs = (G.__privRuns ??= new Map<string, State>());

/* ---------- folding: same length as the input, so positions map back ---------- */
export const fold = (s: string): string => {
  let o = "";
  for (const ch of s) {
    const d = ch.normalize("NFD");
    let c = d[0] ?? ch;
    if (c === "’" || c === "‘") c = "'";
    if (c === "œ") c = "o"; if (c === "æ") c = "a";
    o += c.toLowerCase();
  }
  return o;
};
const isWordCh = (c: string | undefined) => !!c && /[\p{L}\p{N}_]/u.test(c);

/* ---------- known data (git-ignored web/.private/known.json) ---------- */
type Compiled = { sur: Set<string>; reSur: RegExp | null; names: Map<string, TokenKind>; re: RegExp | null; first: Set<string>; blockE: Set<string>; blockP: Set<string>; loaded: boolean };
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function loadKnown(): Compiled {
  if (G.__privKnown) return G.__privKnown;
  const c: Compiled = { sur: new Set(), reSur: null, names: new Map(), re: null, first: new Set(), blockE: new Set(), blockP: new Set(), loaded: false };
  const file = [process.env.PRIVACY_KNOWN, join(process.cwd(), ".private", "known.json"), join(process.cwd(), "web", ".private", "known.json")].find((f) => f && existsSync(f));
  if (file) {
    const k = JSON.parse(readFileSync(file, "utf8")) as Known;
    for (const n of k.clients) if (n.length >= 5) c.names.set(fold(n), "CLIENT");
    for (const p of k.persons) {
      const parts = p.trim().split(/\s+/);
      if (parts.length < 2) continue;
      c.names.set(fold(p), "PERSON");
      c.names.set(fold(`${parts.slice(1).join(" ")} ${parts[0]}`), "PERSON"); // reversed order
    }
    for (const f of k.firstNames) c.first.add(fold(f));
    for (const n of k.surnames ?? []) c.sur.add(fold(n));
    if (c.sur.size) c.reSur = new RegExp([...c.sur].sort((a, b) => b.length - a.length).map(esc).join("|"), "g");
    for (const e of k.blockedEmails) c.blockE.add(e);
    for (const p of k.blockedPhones) c.blockP.add(p);
    const keys = [...c.names.keys()].sort((a, b) => b.length - a.length).map(esc);
    c.re = keys.length ? new RegExp(keys.join("|"), "g") : null;
    c.loaded = true;
  }
  return (G.__privKnown = c);
}

/* ---------- runs ---------- */
export const newRun = (): Run => {
  const id = randomUUID();
  runs.set(id, { map: new Map(), real: new Map(), counts: {}, exchanges: [], at: Date.now() });
  if (runs.size > 200) for (const [k, v] of runs) if (Date.now() - v.at > 2 * 3600e3 || runs.size > 200) runs.delete(k);
  return { id };
};
const st = (r: Run): State => {
  let s = runs.get(r.id);
  if (!s) { s = { map: new Map(), real: new Map(), counts: {}, exchanges: [], at: Date.now() }; runs.set(r.id, s); }
  return s;
};
function token(s: State, kind: TokenKind, original: string): string {
  const key = kind + ":" + fold(original).replace(/\s+/g, " ").trim();
  const have = s.map.get(key);
  if (have) return have;
  const n = (s.counts[kind] = (s.counts[kind] ?? 0) + 1);
  const t = `${kind}_${n}`;
  s.map.set(key, t); s.real.set(t, original);
  return t;
}

/* ---------- detection ---------- */
type Span = { a: number; b: number; kind: TokenKind; pr: number };
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[A-Za-z]{2,}/gu;
const IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b/g;
const IBAN_PART = /\b(?:FR|DE|BE|ES|IT|CH|LU|GB|NL|PT|MC)\d{2}(?:[ ]?\d{4}){2,}(?:[ ]?\d{1,4})?(?!\d)/g;
const SIRET = /(?<![\d])\d{3}[ .]?\d{3}[ .]?\d{3}[ .]?\d{5}(?![\d])/g;
const PHONE = /(?<![\w.])(?:\+33[ .]?|0033[ .]?|0)[1-9](?:[ .\-]?\d{2}){4}(?![\d])/g;
const STREET = ["rue", "avenue", "av.", "boulevard", "bd", "chemin", "place", "cours", "impasse", "allée", "allee", "quai", "route", "passage", "square", "zone industrielle", "zi"].map((w) => w.replace(/^./, (c) => `[${c}${c.toUpperCase()}]`).replace(/\./g, "\\.")).join("|");
const ADDRESS = new RegExp(`(?<![\\p{L}\\d])\\d{1,3}(?:\\s?(?:bis|ter))?,?\\s+(?:${STREET})\\s+(?:(?:de la|de l'|des|du|de|d'|la|le|les|l')\\s?)?[\\p{L}'’\\-]+(?:\\s+(?:(?:de la|de l'|des|du|de|d'|la|le|les|l')\\s?)?[\\p{Lu}][\\p{L}'’\\-]+){0,3}(?:,?\\s+\\d{5}\\s+[\\p{Lu}][\\p{L}'’\\-]+(?:[ \\-][\\p{Lu}][\\p{L}'’\\-]+){0,2})?`, "gu");
const CODE_CITY = /(?<!\d)\d{5}\s+[\p{Lu}][\p{L}'’\-]+(?:[ \-][\p{Lu}][\p{L}'’\-]+){0,2}/gu;
const CIVIL = /(?<![\p{L}])(?:M\.|Mr\.?|MM\.|Mme\.?|Mlle\.?|Monsieur|Madame|Mademoiselle|Dr\.?|Docteur|Ma[iî]tre|Me)\s+((?:[\p{Lu}][\p{L}'’\-]+)(?:\s+(?:de |du |d'|le |la )?[\p{Lu}][\p{L}'’\-]+){0,2})/gu;
const cap = (w: string) => w.replace(/^./, (c) => `[${c}${c.toUpperCase()}]`);
const trig = (ws: string[]) => ws.map(cap).join("|");
const INTRO = new RegExp(`(?:${trig(["je m'appelle","je suis","c'est","ici","de la part de","contact :","contact:","signé :","signé:","interlocuteur :","nom :","nom:"])})\\s+((?:[\\p{Lu}][\\p{L}'’\\-]+)(?:\\s+[\\p{Lu}][\\p{L}'’\\-]+){1,2})`, "gu");
const GREET = new RegExp(`(?:${trig(["bonjour","bonsoir","salut","hello","cher","chère","merci"])})\\s+((?:[\\p{Lu}][\\p{L}'’\\-]+))(?=[ ,.!\\n]|$)`, "gu");
const SIGN = new RegExp(`(?:${trig(["cordialement","cdt","bien à vous","bien cordialement","merci d'avance","merci","bonne journée","salutations","respectueusement"])})[ ,.!]*\\n+\\s*((?:[\\p{Lu}][\\p{L}'’\\-]+)(?:\\s+[\\p{Lu}][\\p{L}'’\\-]+){1,2})`, "gu");

function detect(text: string): Span[] {
  const spans: Span[] = [];
  const add = (a: number, b: number, kind: TokenKind, pr: number) => { if (b > a) spans.push({ a, b, kind, pr }); };
  const known = loadKnown();
  const f = fold(text);
  for (const m of text.matchAll(EMAIL)) add(m.index!, m.index! + m[0].length, "EMAIL", 9);
  for (const m of text.matchAll(IBAN)) { if (/\d{2}/.test(m[0]) && m[0].replace(/\s/g, "").length >= 14) add(m.index!, m.index! + m[0].length, "IBAN", 9); }
  for (const m of text.matchAll(IBAN_PART)) add(m.index!, m.index! + m[0].length, "IBAN", 9);
  for (const m of text.matchAll(SIRET)) add(m.index!, m.index! + m[0].length, "SIRET", 8);
  for (const m of text.matchAll(PHONE)) add(m.index!, m.index! + m[0].length, "PHONE", 7);
  for (const m of text.matchAll(ADDRESS)) add(m.index!, m.index! + m[0].length, "ADDRESS", 6);
  for (const m of text.matchAll(CODE_CITY)) add(m.index!, m.index! + m[0].length, "ADDRESS", 3);
  if (known.re) {
    known.re.lastIndex = 0;
    for (const m of f.matchAll(known.re)) {
      const a = m.index!, b = a + m[0].length;
      if (isWordCh(f[a - 1]) || isWordCh(f[b])) continue;
      add(a, b, known.names.get(m[0])!, 5);
    }
  }
  if (known.reSur) {
    for (const m of f.matchAll(known.reSur)) {
      const a = m.index!, b = a + m[0].length;
      if (isWordCh(f[a - 1]) || isWordCh(f[b]) || f[a - 1] === "-" || f[b] === "-") continue;
      if (/^\p{Ll}/u.test(text[a]!) && !/^\p{Lu}/u.test(text[a]!)) continue; // a bare surname must be capitalised in the text
      add(a, b, "PERSON", 1);
    }
  }
  for (const re of [CIVIL, INTRO, SIGN, GREET]) {
    for (const m of text.matchAll(re)) {
      if (!m[1] || (re === GREET && STOP.has(fold(m[1])))) continue;
      const a = m.index! + m[0].lastIndexOf(m[1]);
      add(a, a + m[1].length, "PERSON", 4);
    }
  }
  // Known first name + capitalised/ALLCAPS word, in either order ("Jean Dupont", "DUPONT Jean").
  if (known.first.size) {
    for (const m of text.matchAll(/(?<![\p{L}'’\-])([\p{Lu}][\p{L}'’\-]+)[ ]+([\p{Lu}][\p{L}'’\-]+)(?![\p{L}'’\-])/gu)) {
      const a = fold(m[1]!), b = fold(m[2]!);
      const firstish = (x: string) => known.first.has(x) || (x.includes("-") && x.split("-").some((y) => known.first.has(y)));
      const hyph = (x: string) => x.includes("-");
      if (firstish(a) && !STOP.has(b) || firstish(b) && !STOP.has(a) || (hyph(a) && known.sur.has(b)) || (hyph(b) && known.sur.has(a))) add(m.index!, m.index! + m[0].length, "PERSON", 2);
    }
  }
  // resolve overlaps: higher priority first, then longer
  spans.sort((x, y) => y.pr - x.pr || (y.b - y.a) - (x.b - x.a) || x.a - y.a);
  const kept: Span[] = [];
  for (const s of spans) if (!kept.some((k) => s.a < k.b && s.b > k.a)) kept.push(s);
  return kept.sort((x, y) => x.a - y.a);
}
const STOP = new Set(["madame", "monsieur", "mesdames", "messieurs", "equipe", "tous", "toute", "le", "la", "les", "de", "du", "des", "merci", "bonjour", "facture", "client", "contrat", "machine", "paris", "lyon"]);

export function mask(text: string, run: Run): MaskResult {
  const s = st(run);
  s.at = Date.now();
  const spans = detect(text);
  let out = "", at = 0;
  const kinds: Partial<Record<TokenKind, number>> = {};
  const replacements: Replacement[] = [];
  for (const sp of spans) {
    out += text.slice(at, sp.a);
    const tok = token(s, sp.kind, text.slice(sp.a, sp.b));
    replacements.push({ start: sp.a, end: sp.b, type: sp.kind, token: tok, outStart: out.length, outEnd: out.length + tok.length });
    out += tok;
    kinds[sp.kind] = (kinds[sp.kind] ?? 0) + 1;
    at = sp.b;
  }
  out += text.slice(at);
  return { text: out, masked: spans.length, kinds, replacements };
}

export function maskDeep<T>(value: T, run: Run): T {
  if (typeof value === "string") return mask(value, run).text as unknown as T;
  if (Array.isArray(value)) return value.map((v) => maskDeep(v, run)) as unknown as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, maskDeep(v, run)])) as T;
  return value;
}

const TOKEN_RE = /\b(?:CLIENT|PERSON|EMAIL|PHONE|ADDRESS|SIRET|IBAN)_\d+\b/g;
export function unmask(text: string, run: Run): string {
  const s = st(run);
  return text.replace(TOKEN_RE, (t) => s.real.get(t) ?? "").replace(/[ \t]{2,}/g, " ");
}

export function minimise<T extends Record<string, unknown>>(rows: T[], columns: readonly string[]): Partial<T>[] {
  return rows.map((r) => Object.fromEntries(columns.filter((c) => c in r).map((c) => [c, r[c]])) as Partial<T>);
}

export function view(real: string, run: Run): PrivacyView {
  const m = mask(real, run);
  return { seen: m.text, shown: unmask(m.text, run), masked: m.masked, kinds: m.kinds, note: "Pseudonymisation et minimisation des données : des étapes qui soutiennent le RGPD. Jeu de données synthétique." };
}

export class PrivacyUnavailable extends Error { constructor() { super("privacy list missing: model calls refused"); this.name = "PrivacyUnavailable"; } }
/** In production (or PRIVACY_REQUIRE=1) a missing names list means NO model call at all. */
export const privacyReady = (): boolean => loadKnown().loaded || !(process.env.NODE_ENV === "production" || process.env.PRIVACY_REQUIRE === "1");
export async function throughGateway(prompt: string, run: Run, send: (maskedPrompt: string) => Promise<string>) {
  if (!privacyReady()) throw new PrivacyUnavailable();
  const m = mask(prompt, run);
  const answerMasked = await send(m.text);
  const answer = unmask(answerMasked, run);
  const s = st(run);
  s.exchanges.push({ seen: m.text, shown: prompt, masked: m.masked, at: Date.now() });
  if (s.exchanges.length > 50) s.exchanges.shift();
  return { answer, answerMasked, masked: m.masked };
}
/** For GET views: what the AI saw vs what the human sees, per run. */
export function exchanges(run: Run) { const s = st(run); return { items: s.exchanges, masked: s.exchanges.reduce((n, e) => n + e.masked, 0) }; }

const digits = (s: string) => s.replace(/\D/g, "");
export function isBlockedContact(value: string): boolean {
  const k = loadKnown();
  const v = value.trim().toLowerCase();
  if (v.includes("@")) return k.blockE.has(v);
  const d = digits(v);
  if (d.length < 9) return false;
  const n = "0" + d.slice(-9);
  return k.blockP.has(n);
}
export const knownLoaded = () => loadKnown().loaded;

/** Block check by hash (the browser never sends the number or address itself). Fails closed if the data list is missing. */
let hashes: Set<string> | null = null;
export function isBlockedHash(hash: string): boolean {
  const k = loadKnown();
  if (!k.loaded) return true;
  if (!hashes) {
    hashes = new Set();
    for (const e of k.blockE) hashes.add(createHash("sha256").update("kaoly-contact:" + e).digest("hex"));
    for (const p of k.blockP) hashes.add(createHash("sha256").update("kaoly-contact:" + p).digest("hex"));
  }
  return hashes.has(hash.toLowerCase());
}
