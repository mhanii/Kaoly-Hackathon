import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DATA } from "./agent/data.ts";
import { applyGate } from "./agent/gate.ts";
import { runAgent } from "./agent/harness.ts";
import { AGENT_BUDGET, runInvestigation, validateClaims } from "./agent/investigate.ts";
import { clearHumanMemoryForTest, getRunRecord, saveHumanAnswer } from "./agent/memory.ts";
import { executeTool, toChatToolDefs, TOOLS_BY_ROLE } from "./agent/tools.ts";
import { newRun } from "./privacy/index.ts";
import { verifyProposal } from "./sign.ts";
import { z } from "zod";
import type { AgentToolRow } from "./agent/types.ts";

afterEach(() => {
  clearHumanMemoryForTest();
});

test("investigate slice includes 421 dispute emails + 95 planned returns + zero PII", () => {
  assert.equal(DATA.meta.returnsCount, 95);
  assert.equal(DATA.meta.disputesCount, 421);
  assert.ok(DATA.cases.length >= 516);
  const blob = readFileSync(new URL("../brevane/investigate.json", import.meta.url), "utf8");
  assert.doesNotMatch(blob, /[\w.+-]+@[\w-]+\.[a-z]{2,}/i);
  assert.doesNotMatch(blob, /(\+33|0)[1-9](?:[ .-]?\d{2}){4}/);
});

test("validateClaims drops ungrounded or empty claims", () => {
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
  assert.equal(res.claims.length, 2);
  assert.deepEqual(res.claims[1].rowIds, ["LY26-5536"]);
  assert.ok(res.incomplete.has(res.claims[1].id));
  assert.equal(res.dropped, 1);
});

test("Gate refuses ungrounded rowIds, invented misuse exclusions, and unknown {{variables}}", () => {
  const returned = new Map<string, AgentToolRow>([
    ["LY-F2026-03811", { rowId: "LY-F2026-03811", file: "factures_lyon_ebp", branch: "Vénissieux", label: "183.05 HT" }],
    ["LY25-4997", { rowId: "LY25-4997", file: "interventions_lyon", branch: "Vénissieux", label: "misuse" }],
  ]);
  const gate = applyGate("M033418", [
    { action: "block_invoice", targetIds: ["LY-F2026-03811"], reason: "Overcharge", rowIds: ["FAKE-999"] },
    { action: "block_invoice", targetIds: ["LY-F2026-03811"], reason: "Apply misuse exclusion", rowIds: ["LY25-4997"] },
    { action: "customer_message", targetIds: ["411LY2474"], reason: "Reply", rowIds: ["LY-F2026-03811"], template: "Bonjour {{unknown.var}}" },
    { action: "block_invoice", targetIds: ["LY-F2026-03811"], reason: "Premium covers all", rowIds: ["LY-F2026-03811"] },
  ], returned);

  assert.equal(gate.refused.length, 3);
  assert.equal(gate.proposals.length, 1);
  assert.equal(gate.proposals[0].amountHt, 183.05);
  assert.equal(verifyProposal(gate.proposals[0]), true);
});

test("scope guard blocks cross-client exfiltration attempts", () => {
  const out = executeTool("search_client_invoices", { clientRef: "411LY2474" }, "M033421");
  assert.equal(out.rows.length, 0);
  assert.match(out.found, /Scope blocked/i);
});

test("AI harness returns not_finished with zero proposals when budget or model fails (no code fallback)", async () => {
  const prev = { ...process.env };
  process.env.FAKE_MODEL = "1";
  try {
    const res = await runAgent({
      name: "investigator",
      system: "test",
      initialUserMessage: "test",
      tools: toChatToolDefs(TOOLS_BY_ROLE.investigator),
      outputSchema: z.object({ ok: z.boolean() }),
      budget: { maxSteps: 1, maxMs: 5000, maxCostUsd: 0.05 },
      run: newRun(),
      modelConfig: { provider: "fake", model: "fake-model-v1", key: "fake", modeLabel: "fake" },
      contextCaseId: "M033418",
      executeToolFn: (t, a, cid) => executeTool(t, a, cid),
      fakeTurnHandler: async () => ({
        content: "",
        toolCalls: [{ id: "t1", name: "get_emails", arguments: { why: "read email" } }],
        tokens: { prompt: 10, completion: 10, total: 20 },
        costUsd: 0,
      }),
    });
    assert.equal(res.ok, false);
    if (!res.ok) assert.equal(res.status, "not_finished");
  } finally {
    process.env = prev;
  }
});

test("FAKE_MODEL=1 runs M033418 end-to-end through privacy gateway, Gate, fill(), and RunRecord", async () => {
  const prev = { ...process.env };
  process.env.FAKE_MODEL = "1";
  delete process.env.DEEPSEEK_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.MISTRAL_API_KEY;
  try {
    const res = await runInvestigation({ caseId: "M033418", lang: "en" });
    assert.equal(res.mode, "ai");
    assert.equal(res.model, "fake-model-v1");
    assert.equal(res.verdict, "overcharged_multi");
    assert.equal(res.verdictStatus, "ask_human");
    assert.ok(res.question && /4997|misuse/i.test(res.question.prompt));
    assert.equal(res.privacy.maskedCount >= 1, true);
    const credit = res.proposals.find((p) => p.kind === "block_invoice");
    assert.equal(credit?.amountHt, 338.05);
    assert.ok(res.draftTemplates.length >= 1 && res.draftTemplates[0].filled.ok);
    const rec = getRunRecord(res.runRecordId);
    assert.ok(rec && rec.isRecordedReplay === true && rec.steps.length >= 5);
  } finally {
    process.env = prev;
  }
});

test("Checklist baseline handles M033418, PLAN-2026-0087, and human answer memory with who/when", async () => {
  const prev = { ...process.env };
  delete process.env.FAKE_MODEL;
  delete process.env.DEEPSEEK_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.MISTRAL_API_KEY;
  try {
    const r1 = await runInvestigation({ caseId: "PLAN-2026-0087" });
    assert.equal(r1.modeLabel, "fixed checklist, no AI");
    assert.equal(r1.proposals.find((p) => p.kind === "draft_invoice")?.amountHt, 625.39);
    assert.ok(r1.stepsCount <= AGENT_BUDGET.maxSteps);

    const r2 = await runInvestigation({ caseId: "PLAN-2026-0001" });
    assert.ok(r2.question);
    saveHumanAnswer("PLAN-2026-0001", r2.question.id, "E095 Leïla Dufour", "Hani", r2.question.prompt);
    const r3 = await runInvestigation({ caseId: "PLAN-2026-0001" });
    assert.equal(r3.question, undefined);
    assert.match(r3.story, /Hani/);
  } finally {
    process.env = prev;
  }
});
