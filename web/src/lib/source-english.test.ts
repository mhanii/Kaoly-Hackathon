import test from "node:test";
import assert from "node:assert/strict";
import { DATA, EMAIL_BY_ID } from "./agent/data.ts";
import { eventEnglish, jobEnglish, report } from "./source-english.ts";
import { readRules } from "./rules.ts";
import plan from "../brevane/plan.json" with { type: "json" };
import threads from "../brevane/threads.json" with { type: "json" };
import type { PlanJob, ThreadEvent } from "./types.ts";

test("English source projections preserve row IDs, status codes and the prior complaint", () => {
  assert.match(EMAIL_BY_ID.get("M033418")!.body, /^Again\./);
  const prior = EMAIL_BY_ID.get("M018670")!;
  const reply = EMAIL_BY_ID.get("M018671")!;
  assert.equal(prior.matchedRef, "LY-F2025-01279");
  assert.equal(reply.thread, prior.id);
  assert.match(reply.body, /will get back to you/);
  assert.ok(
    DATA.emails.every((e) => !e.body.includes("Translation unavailable")),
  );
  const job = DATA.jobSheets.find((j) => j.id === "LY25-4997")!;
  assert.equal(job.status, "TERMINEE");
  assert.match(job.observations, /Usage problem/);
  assert.match(
    report("Diag : bras de lavage / rinçage HS. Changé (BRAS-VUL-100). RAS."),
    /BRAS-VUL-100/,
  );
  assert.match(report("ne refroidit plus : nettoya"), /Not cooling.*…$/);
});

test("scheduled jobs, evidence and thread notes are translated before display", () => {
  const jobs = (plan.jobs as PlanJob[]).map(jobEnglish);
  const duplicate = jobs.find((job) => job.id === "PLAN-2026-0008")!;
  assert.match(duplicate.checks[0].detail, /26 Nov 2026.*€718\.11 excl\. VAT/);
  const events = Object.values(threads).flatMap((t) =>
    (t.events as ThreadEvent[]).map(eventEnglish),
  );
  for (const event of events) {
    assert.doesNotMatch(
      [event.title, event.detail, event.evidence?.quote].join(" "),
      /Translation unavailable|facture|résolu|pièce|réglée|prévu le|planifié|interventions? le/i,
    );
  }
});

test("the phone samples work without a model and only explicit advice triggers a quote", () => {
  const job = { kind: "depannage" } as const;
  const catalogue = DATA.prices.map((p) => ({
    ...p,
    stock: { Gennevilliers: 0, Vénissieux: 0 },
  }));
  const note = (s: string) => readRules(s, job, catalogue);
  const fixed = note(
    "Fixed the Glacéo cabinet in 45 minutes. Replaced thermostat THERM-UNI-100. Recommend replacing the old cabinet and preparing a quote.",
  );
  assert.equal(fixed.outcome, "fixed");
  assert.equal(fixed.minutesOnSite, 45);
  assert.equal(fixed.parts[0].ref, "THERM-UNI-100");
  assert.equal(fixed.replacementAdvised?.what, "cabinet");
  assert.deepEqual(fixed.missing, []);
  assert.equal(note("Customer absent on arrival.").outcome, "client_absent");
  assert.equal(note("Not fixed in 45 minutes.").outcome, "not_fixed");
  assert.deepEqual(
    note("We need to order a part for the return visit.").missing,
    ["Which part?"],
  );
  assert.equal(
    note(
      "Fixed the ice machine. Replaced thermostat THERM-UNI-100 in 40 minutes.",
    ).replacementAdvised,
    undefined,
  );
});
