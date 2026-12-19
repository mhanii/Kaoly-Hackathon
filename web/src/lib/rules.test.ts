import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  billableHours, priceVisit, warranty, readRules, checkFacts, slotClashes, maskPersonal, parseMinutes, stockStatus,
  proposalsFromFacts, proposalsFromChecks, type CataloguePart, type ThreadCtx,
} from "./rules.ts";
import type { PlanJob, Evidence } from "./types.ts";

const catalogue: CataloguePart[] = JSON.parse(readFileSync(new URL("../brevane/catalogue.json", import.meta.url), "utf8"));
const plan: { jobs: PlanJob[]; summary: { total: number; byKind: Record<string, number> } } =
  JSON.parse(readFileSync(new URL("../brevane/plan.json", import.meta.url), "utf8"));
const threads: Record<string, { ctx: ThreadCtx }> = JSON.parse(readFileSync(new URL("../brevane/threads.json", import.meta.url), "utf8"));
const ev: Evidence = { file: "note du technicien", rowId: "note-test", quote: "test" };
const job = (id: string) => plan.jobs.find((j) => j.id === id)!;

test("the data reproduces the findings: 190 jobs, 48 returns already done, 20 double-booked slots", () => {
  assert.equal(plan.jobs.length, 190);
  assert.equal(plan.jobs.filter((j) => j.checks.some((c) => c.kind === "already_done")).length, 48);
  assert.equal(slotClashes(plan.jobs).length, 20);
  assert.equal(plan.summary.byKind.double_booked, slotClashes(plan.jobs).flat().length);
});

test("Fratelli: the compressor was fitted on 26 November and invoiced", () => {
  const f = job("PLAN-2026-0008");
  const c = f.checks.find((c) => c.kind === "already_done")!;
  assert.ok(c.evidence.some((e) => e.rowId === "INT-IDF-2026-18135"));
  assert.ok(c.evidence.some((e) => e.rowId === "FA2026-013806"));
  assert.match(c.detail, /718,11/);
  const props = proposalsFromChecks(f);
  assert.deepEqual(props.map((p) => p.kind), ["cancel_visit", "customer_message"]);
  assert.ok(props.every((p) => p.needsApproval));
  assert.match(props[1].message!, /confirmer/);
});

test("no phone number or e-mail in the data slice", () => {
  const blob = readFileSync(new URL("../brevane/plan.json", import.meta.url), "utf8") + readFileSync(new URL("../brevane/threads.json", import.meta.url), "utf8");
  assert.doesNotMatch(blob, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  assert.doesNotMatch(blob, /(\+33|0)[1-9](?:[ .-]?\d{2}){4}/);
});

test("labour: per half-hour started, one-hour minimum", () => {
  assert.equal(billableHours(10), 1);
  assert.equal(billableHours(60), 1);
  assert.equal(billableHours(61), 1.5);
  assert.equal(billableHours(95), 2);
});

test("out-of-contract breakdown in Lyon: travel 69, labour 86/h, part at catalogue price", () => {
  const r = priceVisit({ agency: "Vénissieux", kind: "depannage", contract: null, minutes: 45, parts: [{ ref: "X", label: "Pièce", qty: 1, sellHt: 100 }] });
  assert.equal(r.totalHt, 69 + 86 + 100);
  assert.equal(r.naiveTotalHt, r.totalHt);
});

test("return travel is never billed, even out of contract; labour is", () => {
  const r = priceVisit({ agency: "Gennevilliers", kind: "revisite", contract: null, minutes: 30, parts: [] });
  assert.equal(r.lines[0].totalHt, 0);
  assert.equal(r.totalHt, 92);
});

test("Confort covers travel and labour, bills parts; Premium covers parts too", () => {
  const part = [{ ref: "X", label: "Pièce", qty: 1, sellHt: 250 }];
  const confort = priceVisit({ agency: "Vénissieux", kind: "depannage", contract: { plan: "Confort", active: true }, minutes: 90, parts: part });
  assert.equal(confort.totalHt, 250);
  assert.equal(confort.naiveTotalHt, 69 + 1.5 * 86 + 250);
  const premium = priceVisit({ agency: "Vénissieux", kind: "depannage", contract: { plan: "Premium", active: true }, minutes: 90, parts: part });
  assert.equal(premium.totalHt, 0);
  const essentiel = priceVisit({ agency: "Vénissieux", kind: "depannage", contract: { plan: "Essentiel", active: true }, minutes: 90, parts: part });
  assert.equal(essentiel.totalHt, 1.5 * 86 + 250);
  const expired = priceVisit({ agency: "Vénissieux", kind: "depannage", contract: { plan: "Premium", active: false }, minutes: 60, parts: [] });
  assert.equal(expired.totalHt, 69 + 86);
});

test("contract customer absent pays nothing; out-of-contract pays travel", () => {
  assert.equal(priceVisit({ agency: "Gennevilliers", kind: "depannage", contract: { plan: "Essentiel", active: true }, minutes: 0, parts: [], clientAbsent: true }).totalHt, 0);
  assert.equal(priceVisit({ agency: "Gennevilliers", kind: "depannage", contract: null, minutes: 0, parts: [], clientAbsent: true }).totalHt, 79);
});

test("warranty: duration by brand, consumables excluded, claim within 60 days", () => {
  const comp = catalogue.find((c) => c.family === "COMP" && c.brand === "Polarys")!;
  const w = warranty(comp, "Polarys", "2025-06-01", "2026-12-02");
  assert.equal(w.eligible, true);
  if (w.eligible) { assert.equal(w.claimBy, "2027-01-31"); assert.equal(w.amountHt, Math.round((comp.buyHt! + 65) * 100) / 100); }
  assert.equal(warranty(comp, "Kalda", "2025-06-01", "2026-12-02").eligible, false);
  const fluid = catalogue.find((c) => c.family === "FLUID")!;
  assert.equal(warranty(fluid, "Polarys", "2026-06-01", "2026-12-02").eligible, false);
});

test("stock status: van, local warehouse, other agency, none", () => {
  const p: CataloguePart = { ref: "R", label: "L", family: "COMP", brand: null, buyHt: 1, sellHt: 2, stock: { Gennevilliers: 0, "Vénissieux": 2 } };
  assert.equal(stockStatus(p, "Gennevilliers", 1), "van");
  assert.equal(stockStatus(p, "Vénissieux", 0), "local");
  assert.equal(stockStatus(p, "Gennevilliers", 0), "other_agency");
  assert.equal(stockStatus({ ...p, stock: { Gennevilliers: 0, "Vénissieux": 0 } }, "Gennevilliers", 0), "none");
});

test("masking phones and e-mails before any model call", () => {
  const mail = ["jean", "exemple.fr"].join("@");
  const phone = ["06", "12", "34", "56", "78"].join(" ");
  assert.equal(maskPersonal(`rappeler au ${phone} ou ${mail}`), "rappeler au [numéro masqué] ou [e-mail masqué]");
});

test("French durations", () => {
  assert.equal(parseMinutes("resté 45 minutes"), 45);
  assert.equal(parseMinutes("1h30 sur place"), 90);
  assert.equal(parseMinutes("une heure et demie"), 90);
  assert.equal(parseMinutes("trois quarts d'heure"), 45);
  assert.equal(parseMinutes("vingt minutes"), 20);
  assert.equal(parseMinutes("c'est réparé"), undefined);
});

test("rules reader: fixed with the expected part and a duration", () => {
  const j = job("PLAN-2026-0008");
  const f = readRules("Compresseur changé, ça refroidit bien, resté une heure et demie.", j, catalogue);
  assert.equal(f.outcome, "fixed");
  assert.equal(f.parts[0].ref, "COMP-KAL-114");
  assert.equal(f.minutesOnSite, 90);
  assert.deepEqual(f.missing, []);
});

test("rules reader: a part with no name asks a question instead of inventing one", () => {
  const j = { kind: "depannage" as const, equipment: { id: "E", label: "Vitrine", brand: "Polarys" } };
  const f = readRules("Il faut commander une pièce, je repasse la semaine prochaine.", j, catalogue);
  assert.equal(f.outcome, "part_needed");
  assert.equal(f.parts.length, 0);
  assert.ok(f.missing.some((m) => /Quelle pièce/.test(m)));
});

test("rules reader: replacement advice is not a fitted part", () => {
  const j = { kind: "depannage" as const, equipment: { id: "E", label: "Meuble frigorifique", brand: "Polarys" } };
  const f = readRules("C'est réparé, 40 minutes, mais il faudrait remplacer le meuble qui est en fin de vie.", j, catalogue);
  assert.equal(f.outcome, "fixed");
  assert.equal(f.replacementAdvised?.what, "meuble");
});

test("unknown references never pass", () => {
  const f = checkFacts({ outcome: "part_needed", parts: [{ ref: "ZZZ-ABC-999", label: "truc", heard: "ZZZ" }], missing: [] }, catalogue);
  assert.equal(f.parts[0].ref, undefined);
  assert.ok(f.missing.length >= 1);
});

test("Lyon Confort job: a fixed note blocks the rate-card invoice and shows the correct amount", () => {
  const lyon = plan.jobs.find((j) => j.agency === "Vénissieux" && j.kind === "depannage" && j.contract?.active && j.contract.plan === "Confort")!;
  assert.ok(lyon, "a live Lyon Confort breakdown exists");
  const ctx = threads[lyon.id].ctx;
  const facts = readRules("Réparé, ça refroidit, 50 minutes sur place.", lyon, catalogue);
  const props = proposalsFromFacts(lyon, ctx, facts, catalogue, ev);
  const block = props.find((p) => p.kind === "block_invoice")!;
  assert.ok(block);
  assert.equal(block.amountHt, 0);
  assert.ok(block.lines!.every((l) => l.totalHt === 0 && l.coveredBy));
});

test("a note with no part named produces no order and no invoice", () => {
  const lyon = plan.jobs.find((j) => j.agency === "Vénissieux" && j.kind === "depannage")!;
  const facts = readRules("Il manque une pièce, je repasse.", lyon, catalogue);
  const props = proposalsFromFacts(lyon, threads[lyon.id].ctx, facts, catalogue, ev);
  assert.equal(props.filter((p) => p.kind === "order_part" || p.kind === "draft_invoice" || p.kind === "block_invoice").length, 0);
});

const recommendations = [
  "Compresseur changé, ça refroidit. Par contre l armoire à côté est très vieille, il faut prévoir un remplacement.",
  "L’armoire est ancienne, prévoir un remplacement.",
  "Machine à changer bientôt.",
  "Faudrait la remplacer.",
  "Proposer un devis pour la vitrine.",
  "Il faudrait changer cette armoire.",
  "Machine a changer bientot.",
  "Il faut le remplacer.",
  "Je conseille de remplacer le meuble.",
];
const noAdvice = [
  "La vitrine est en fin de vie.",
  "Elle est fatiguee.",
  "L'armoire est vieille.",
  "Cette hotte est fatiguée.",
  "L appareil est vetuste.",
  "Réparé mais le frigo est trop vieux.",
  "Pas besoin de la remplacer.",
  "Je l ai remplacée.",
  "Je l’ai remplacée, OK.",
  "La machine n'est pas vieille.",
  "Inutile de changer cette armoire.",
  "La cliente refuse le devis.",
  "Faudrait la remplacer ?",
  "Compresseur à remplacer.",
  "J'ai changé la sonde.",
  "À surveiller, on verra.",
];
for (const text of [...recommendations, ...noAdvice]) {
  test(text, () => {
    const j = job("PLAN-2026-0008");
    const facts = readRules(text,j,catalogue);
    const props = proposalsFromFacts(j,threads[j.id].ctx,facts,catalogue,ev);
    assert.equal(!!facts.replacementAdvised,recommendations.includes(text));
    assert.equal(props.some(p=>p.kind==="draft_quote"), recommendations.includes(text));
    assert(!props.some(p=>p.kind==="draft_invoice"));
    if (text === recommendations[0]) assert(props.some(p=>p.kind==="block_invoice" && p.title.includes("FA2026-013806")));
  });
}

test("age alone is not replacement advice and refusal overrides advice", () => {
  const j = job("PLAN-2026-0145");
  for (const text of [
    "Réparé. La vitrine est ancienne mais elle tourne bien, rien à changer",
    "Je pensais remplacer cette armoire, finalement rien à changer.",
    "Frigo vétuste.",
  ]) assert.equal(readRules(text, j, catalogue).replacementAdvised, undefined);
});
test("unnamed unavailable part needs clarification", () => {
  const j = job("PLAN-2026-0145");
  const f = readRules("J'ai pas la bonne pièce, faut que je repasse", j, catalogue);
  assert.equal(f.outcome, "part_needed");
  assert.deepEqual(f.missing, ["Quelle pièce ?"]);
});
test("spoken duration and completed repair", () => {
  const j = job("PLAN-2026-0145");
  const f = readRules("Dépannage fini, une heure et demie sur place, tout refroidit", j, catalogue);
  assert.equal(f.outcome, "fixed");
  assert.equal(f.minutesOnSite, 90);
  assert.equal(parseMinutes("deux heures et demie"),150);
});
