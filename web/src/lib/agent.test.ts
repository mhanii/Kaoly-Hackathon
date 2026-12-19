import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DATA } from "./agent/data.ts";
import { clearHumanMemoryForTest, saveHumanAnswer } from "./agent/memory.ts";
import { AGENT_BUDGET, runInvestigation, validateClaims } from "./agent/investigate.ts";
import { verifyProposal } from "./sign.ts";
import type { AgentToolRow } from "./agent/types.ts";

afterEach(() => {
  clearHumanMemoryForTest();
});

test("investigate slice contains 95 planned returns + 30 additional cases and zero PII", () => {
  assert.equal(DATA.meta.returnsCount, 95);
  assert.equal(DATA.cases.length, 125);
  const blob = readFileSync(new URL("../brevane/investigate.json", import.meta.url), "utf8");
  assert.doesNotMatch(blob, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  assert.doesNotMatch(blob, /(\+33|0)[1-9](?:[ .-]?\d{2}){4}/);
});

test("validateClaims drops any claim quoting unreturned or empty rowIds", () => {
  const returned = new Map<string, AgentToolRow>([
    ["LY26-5536", { rowId: "LY26-5536", file: "interventions_lyon", branch: "Vénissieux", label: "Resolved" }],
  ]);
  const res = validateClaims(
    [
      { text: "Valid claim", rowIds: ["LY26-5536"] },
      { text: "Hallucinated id", rowIds: ["LY26-5536", "FAKE-999"] },
      { text: "No provenance", rowIds: [] },
    ],
    returned,
  );
  assert.equal(res.claims.length, 1);
  assert.equal(res.claims[0].text, "Valid claim");
  assert.equal(res.dropped, 2);
});

test("reference case PLAN-2026-0087 (411LY1092): full cross-branch story, 3 signed actions, Essentiel pricing", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const steps: string[] = [];
    const res = await runInvestigation(
      { caseId: "PLAN-2026-0087", lang: "en" },
      { onStep: (s) => steps.push(s.tool) },
    );
    assert.equal(res.mode, "checklist");
    assert.equal(res.modeLabel, "fixed checklist, no AI");
    assert.ok(res.stepsCount <= AGENT_BUDGET.maxSteps);
    assert.ok(steps.includes("get_job_sheets"));
    assert.ok(steps.includes("get_invoices"));
    assert.ok(steps.includes("get_calls"));
    assert.equal(res.contradiction, true);
    assert.match(res.story, /LY26-5536/);
    assert.match(res.story, /no invoice yet in the export/i);
    assert.match(res.story, /2027-01-04/);
    assert.match(res.story, /68 s/);
    assert.deepEqual(
      res.proposals.map((p) => p.kind),
      ["cancel_visit", "draft_invoice", "customer_message"],
    );
    const inv = res.proposals.find((p) => p.kind === "draft_invoice")!;
    assert.equal(inv.amountHt, 625.39);
    // Signed proposals carry valid server HMAC signatures and detect tampering
    assert.equal(verifyProposal(inv), true);
    assert.equal(verifyProposal({ ...inv, amountHt: 9999 }), false);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test("human ambiguity question is asked once and cleared once human answers", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const r1 = await runInvestigation({ caseId: "PLAN-2026-0001" });
    assert.ok(r1.question, "PLAN-2026-0001 should ask about duplicate LDU initials");
    assert.match(r1.question.prompt, /LDU/);
    saveHumanAnswer("PLAN-2026-0001", r1.question.id, "E095 Leïla Dufour");
    const r2 = await runInvestigation({ caseId: "PLAN-2026-0001" });
    assert.equal(r2.question, undefined);
    assert.match(r2.story, /E095 Leïla Dufour/);
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

const EVAL_12: {
  id: string;
  wantContradiction: boolean;
  wantKinds?: string[];
  wantAmountHt?: number;
}[] = [
  { id: "PLAN-2026-0087", wantContradiction: true, wantKinds: ["cancel_visit", "draft_invoice", "customer_message"], wantAmountHt: 625.39 },
  { id: "PLAN-2026-0008", wantContradiction: true, wantKinds: ["cancel_visit", "customer_message"] },
  { id: "PLAN-2026-0001", wantContradiction: true, wantKinds: ["cancel_visit", "draft_invoice", "customer_message"] },
  { id: "PLAN-2026-0081", wantContradiction: true, wantKinds: ["cancel_visit", "draft_invoice", "customer_message"] },
  { id: "PLAN-2026-0009", wantContradiction: true, wantKinds: ["cancel_visit", "order_part"] },
  { id: "LY-F2026-03811", wantContradiction: true, wantKinds: ["block_invoice", "customer_message"], wantAmountHt: 0 },
  { id: "LY-F2026-03801", wantContradiction: true, wantKinds: ["block_invoice", "customer_message"], wantAmountHt: 0 },
  { id: "CLI-30067", wantContradiction: true },
  { id: "PLAN-2026-0145", wantContradiction: false },
  { id: "PLAN-2026-0150", wantContradiction: false },
  { id: "PLAN-2026-0152", wantContradiction: false },
  { id: "PLAN-2026-0180", wantContradiction: false },
];

test("12-case SQL-verified evaluation: 8 contradictions + 4 clean controls", async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    for (const tc of EVAL_12) {
      const res = await runInvestigation({ caseId: tc.id });
      assert.equal(res.contradiction, tc.wantContradiction, `${tc.id} contradiction mismatch`);
      assert.equal(res.droppedClaimsCount, 0, `${tc.id} dropped claims`);
      assert.ok(res.claims.length >= 1, `${tc.id} should cite >=1 grounded claim`);
      if (tc.wantKinds) {
        assert.deepEqual(res.proposals.map((p) => p.kind), tc.wantKinds, `${tc.id} proposal kinds`);
      }
      if (!tc.wantContradiction) {
        assert.equal(res.proposals.length, 0, `${tc.id} clean case should propose 0 actions`);
      }
      if (tc.wantAmountHt !== undefined) {
        const moneyProp = res.proposals.find((p) => p.kind === "draft_invoice" || p.kind === "block_invoice");
        assert.equal(moneyProp?.amountHt, tc.wantAmountHt, `${tc.id} amountHt`);
      }
    }
  } finally {
    if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
  }
});

test("AI mode runs tool loop, drops ungrounded claims, tracks cost, and attaches signed proposals (mock HTTP)", async (t) => {
  const oldEnv = process.env;
  process.env = { ...oldEnv, GEMINI_API_KEY: "mock-key", GEMINI_MODEL: "gemini-2.5-flash" };
  t.after(() => { process.env = oldEnv; });

  const turns = [
    {
      action: "call_tool",
      why: "Check the scheduled return visit PLAN-2026-0087.",
      tool: "get_plan",
      args: { caseId: "PLAN-2026-0087" },
    },
    {
      action: "call_tool",
      why: "Check Lyon job sheets for 411LY1092 to see if the compressor was already fitted.",
      tool: "get_job_sheets",
      args: { clientRef: "411LY1092" },
    },
    {
      action: "call_tool",
      why: "Verify whether LY26-5536 has an invoice in the export and check missed calls.",
      tool: "get_invoices",
      args: { visitId: "LY26-5536" },
    },
    {
      action: "finish",
      why: "Contradiction verified across planning, Lyon sheet, and billing.",
      final: {
        contradiction: true,
        headline: "Compressor already fitted on Nov 23 (LY26-5536); no invoice yet in the export",
        story: "LY26-5536 already fitted COMP-INO-100 on 2026-11-23, yet PLAN-2026-0087 sends E104 again on Dec 1. No invoice yet in the export.",
        claims: [
          { text: "Duplicate return scheduled after completed sheet LY26-5536.", rowIds: ["PLAN-2026-0087", "LY26-5536"] },
          { text: "Hallucinated claim should be dropped.", rowIds: ["FAKE-ROW-999"] },
        ],
      },
    },
  ];
  let idx = 0;
  t.mock.method(globalThis, "fetch", async () => {
    const reply = turns[Math.min(idx++, turns.length - 1)];
    return Response.json({
      candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }],
      usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 150 },
    });
  });

  const streamed: string[] = [];
  const res = await runInvestigation(
    { caseId: "PLAN-2026-0087", lang: "en" },
    { onStep: (s) => streamed.push(`${s.n}:${s.tool}:${s.system}`) },
  );
  assert.equal(res.mode, "ai");
  assert.equal(res.model, "gemini-2.5-flash");
  assert.deepEqual(streamed, ["1:get_plan:planning", "2:get_job_sheets:lyon_sheets", "3:get_invoices:finance"]);
  assert.equal(res.stepsCount, 3);
  assert.equal(res.droppedClaimsCount, 1);
  assert.equal(res.claims.length, 1);
  assert.deepEqual(res.claims[0].rowIds, ["PLAN-2026-0087", "LY26-5536"]);
  assert.deepEqual(res.proposals.map((p) => p.kind), ["cancel_visit", "draft_invoice", "customer_message"]);
  assert.ok(res.estimatedCostUsd > 0);
});
