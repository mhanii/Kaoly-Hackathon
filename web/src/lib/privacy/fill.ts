// Variables on the way back: the model writes "{{contact.name}}"-style placeholders only. After a human approves,
// OUR system fills them. Unknown, misspelt or empty variables block the document and are named. Values are escaped.
export const VARIABLES = [
  "contact.name", "customer.name", "customer.phone", "customer.address",
  "invoice.number", "invoice.amount", "invoice.due_date", "invoice.date",
  "contract.id", "contract.plan", "refund.amount", "company.name", "sender.name", "date.today",
] as const;
export type VariableName = (typeof VARIABLES)[number];
export const listVariables = (): readonly string[] => VARIABLES;

export type FillSegment = { text: string; variable?: string };
export type FillResult =
  | { ok: true; text: string; segments: FillSegment[]; used: string[] }
  | { ok: false; problems: { variable: string; problem: "unknown" | "empty" | "misspelt"; hint?: string }[]; message: string };

const VAR = /\{\{\s*([^{}]*?)\s*\}\}/g;
const lev = (a: string, b: string) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) d[0]![j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length]![b.length]!;
};
/** Values are data, never markup or further placeholders. */
export const escapeValue = (v: string): string =>
  v.normalize("NFC").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")
    .replace(/\{/g, "&#123;").replace(/\}/g, "&#125;").trim();

export function fill(template: string, values: Partial<Record<string, string | number | null | undefined>>): FillResult {
  const problems: { variable: string; problem: "unknown" | "empty" | "misspelt"; hint?: string }[] = [];
  const segments: FillSegment[] = [];
  const used: string[] = [];
  let at = 0;
  const known = new Set<string>(VARIABLES);
  for (const m of template.matchAll(VAR)) {
    const name = m[1] ?? "";
    segments.push({ text: template.slice(at, m.index) });
    at = m.index! + m[0].length;
    if (!known.has(name)) {
      const near = VARIABLES.find((v) => lev(v, name.toLowerCase()) <= 2);
      problems.push({ variable: name, problem: near ? "misspelt" : "unknown", ...(near ? { hint: near } : {}) });
      continue;
    }
    const raw = values[name];
    const val = raw == null ? "" : escapeValue(String(raw));
    if (!val) { problems.push({ variable: name, problem: "empty" }); continue; }
    segments.push({ text: val, variable: name });
    used.push(name);
  }
  segments.push({ text: template.slice(at) });
  // A stray "{{" or "}}" that is not a well-formed variable is also a problem (half-written placeholder).
  const rest = template.replace(VAR, "");
  if (/\{\{|\}\}/.test(rest)) problems.push({ variable: "{{", problem: "unknown", hint: "variable mal fermée" });
  if (problems.length) {
    const names = problems.map((p) => `{{${p.variable}}} (${p.problem === "empty" ? "valeur vide" : p.problem === "misspelt" ? `mal écrite, voulez-vous dire ${p.hint} ?` : "inconnue"})`).join(", ");
    return { ok: false, problems, message: `Document bloqué : ${names}.` };
  }
  return { ok: true, text: segments.map((s) => s.text).join(""), segments: segments.filter((s) => s.text), used };
}
