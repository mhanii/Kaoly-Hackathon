import { test } from "node:test";
import assert from "node:assert/strict";
import { checkerInput, checkerSchema, matchVerdicts, type Verdict } from "./agent/checker.ts";
import { replyTemplate } from "./agent/writer.ts";
import { fill, newRun } from "./privacy/index.ts";
import { gateReviewed } from "./agent/pipeline.ts";
import { executeTool } from "./agent/tools.ts";
import { defaults } from "./settings.ts";
import { runInvestigation } from "./agent/investigate.ts";
import { verifyProposal } from "./sign.ts";
import type { AgentClaim, AgentToolRow, TypedModelAction } from "./agent/types.ts";

const row: AgentToolRow = { rowId: "a", file: "ledger", branch: "Shared", label: "Unpaid" };
const rows = [row, { ...row, rowId: "b", label: "Unrelated" }];
const claim: AgentClaim = {
  id: "one", text: "Payment pending", rowIds: ["a"],
  evidence: [{ file: "ledger", rowId: "a", quote: "Invented quote" }],
};
const claims = [claim, { ...claim, id: "two" }];
const verdicts: Verdict[] = [
  { claimId: "two", reason: "Check the ledger", verdict: "reject" },
  { claimId: "one", reason: "Check the date", verdict: "accept" },
];

test("checker sees only cited tool rows and the claim, with no investigator interpretation", () => {
  assert.deepEqual(checkerInput([claim], rows), [{ claimId: "one", text: claim.text, rows: [row] }]);
  const van = { ...row, file: "van", label: "No stock" };
  assert.deepEqual(checkerInput([claim], [...rows, row, van])[0].rows, [row, van]);
  for (const rowIds of [[], ["a", "missing"]]) {
    assert.throws(() => checkerInput([{ ...claim, rowIds }], rows));
  }
});

test("one verdict per claim; malformed or incomplete checks fail closed", () => {
  for (const invalid of [[], verdicts.slice(1), [...verdicts, ...verdicts], [verdicts[0], verdicts[0]]]) {
    assert.throws(() => matchVerdicts(claims, invalid));
  }
  assert.throws(() => checkerSchema.parse({ verdicts: [{ ...verdicts[0], reason: " " }] }));
  assert.throws(() => checkerSchema.parse({ verdicts, proposals: [] }));
  assert.deepEqual(matchVerdicts(claims, verdicts).map(v => v.verdict), ["accept", "reject"]);
});

test("English replies contain only locally supplied variable values", () => {
  const names = { "contact.name": "Customer", "company.name": "Service" };
  assert.equal(fill(replyTemplate("invoice"), names).ok, false);
  assert.equal(fill(replyTemplate("invoice"), { ...names, "invoice.number": "A" }).ok, true);
  assert.match(replyTemplate("invoice"), /invoice \{\{invoice.number\}\}/);
  assert.match(replyTemplate("visit"), /confirm by phone/);
  for (const kind of ["visit", "general"] as const) {
    assert.match(replyTemplate(kind), /^Hello \{\{contact.name\}\},/);
    assert.ok(fill(replyTemplate(kind), names).ok);
    assert.doesNotMatch(replyTemplate(kind), /invoice|[0-9€]/);
  }
});

test("the reply cites only the accepted plan even when the call and cancellation are disputed", () => {
  const plan = "PLAN-2026-0087";
  const job = "LY26-5536";
  const rows = new Map([
    ...executeTool("get_plan", { caseId: plan }, plan).rows,
    ...executeTool("get_job_sheets", { visitId: job }, plan).rows,
  ].map(r => [r.rowId, r]));
  const action: TypedModelAction = {
    action: "customer_message", targetIds: [plan], rowIds: [plan, job], reason: "Already cancelled",
  };
  const result = gateReviewed(plan, [action, { ...action, action: "cancel_visit" }], rows,
    [{ ...claim, text: "Visit planned", rowIds: [plan] }], [
      { agent: "checker", claimId: "one", status: "accepted", reason: "Scheduled", rowIds: [plan] },
      { agent: "checker", claimId: "two", status: "rejected", reason: "No confirmation", rowIds: [plan, job] },
    ], newRun(), defaults);
  assert.deepEqual(result.refused.map(r => r.action), ["cancel_visit"]);
  assert.deepEqual(result.proposals.map(p => p.kind), ["customer_message"]);
  assert.deepEqual(result.proposals[0].evidence.map(e => e.rowId), [plan]);
  assert.match(result.proposals[0].message!, /confirm by phone/);
  assert.doesNotMatch(result.proposals[0].why, /Already cancelled/);
  assert.ok(verifyProposal(result.proposals[0]));
});

test("email replies use the checked invoice, never missing rows, foreign targets or unchecked values", () => {
  const email = "M033418", invoice = "LY-F2026-03811";
  const rows = new Map([
    ...executeTool("get_emails", { invoiceId: invoice }, email).rows,
    ...executeTool("get_invoices", { invoiceId: invoice }, email).rows,
  ].map(r => [r.rowId, r]));
  const action: TypedModelAction = {
    action: "customer_message", targetIds: [email], rowIds: [email, invoice], reason: "Refund granted",
  };
  const result = gateReviewed(email, [action, { ...action, clientRef: "CLI-foreign" },
    { ...action, invoiceId: "unknown" }, { ...action, rowIds: [invoice, "missing"] }], rows,
    [{ ...claim, rowIds: [invoice] }], [
      { agent: "checker", claimId: "one", status: "accepted", reason: "Invoice found", rowIds: [invoice] },
    ], newRun(), defaults);
  assert.equal(result.refused.length, 3);
  assert.equal(result.proposals.length, 1);
  assert.deepEqual(result.proposals[0].evidence.map(e => e.rowId), [invoice]);
  assert.match(result.proposals[0].message!, /invoice LY-F2026-03811/);
  assert.doesNotMatch(result.proposals[0].why, /Refund granted/);
  assert.ok(verifyProposal(result.proposals[0]));
});

test("accountant invoice decisions need their own checked evidence, even when another invoice passes", async t => {
  const oldEnv = process.env;
  process.env = { ...oldEnv, FAKE_MODEL: "", MISTRAL_API_KEY: "", GEMINI_API_KEY: "", DEEPSEEK_API_KEY: "mock" };
  t.after(() => { process.env = oldEnv; });
  const invoice = "LY-F2026-03811", paid = "LY-F2025-01279";
  const submitted = {
    status: "complete", verdictStatus: "proven", verdict: "overcharged_multi", contradiction: true,
    headline: "Billing review", story: "All invoices are incorrect.", claims: [], actions: [],
    invoiceVerdicts: [
      { invoiceId: invoice, verdict: "proven_wrong", reason: "Unpaid invoice.", rowIds: [invoice] },
      { invoiceId: paid, verdict: "correct", reason: "No payment.", rowIds: [paid] },
      { invoiceId: "LY-F2025-03662", verdict: "correct", reason: "Wrong source.", rowIds: [invoice] },
      { invoiceId: "LY-F2026-04205", verdict: "correct", reason: "Missing job.", rowIds: ["LY-F2026-04205", "missing"] },
    ],
  };
  const calls = [
    { name: "get_invoices", args: {} },
    { name: "submit_result", args: submitted },
    { name: "submit_result", args: { verdicts: [
      { claimId: "claim-2", verdict: "reject", reason: "Payment recorded." },
      { claimId: "claim-1", verdict: "accept", reason: "Payment pending." },
    ] } },
  ];
  t.mock.method(globalThis, "fetch", async () => {
    const turn = calls.shift()!;
    return Response.json({
      choices: [{ message: { tool_calls: [{
        id: "t", type: "function", function: { name: turn.name, arguments: JSON.stringify(turn.args) },
      }] } }],
      usage: { prompt_tokens: 300, completion_tokens: 100, total_tokens: 400 },
    });
  });
  const result = await runInvestigation({ caseId: "M033418", title: "accountant" });
  assert.deepEqual(result.invoiceVerdicts, submitted.invoiceVerdicts.slice(0, 1));
  assert.equal(result.droppedClaimsCount, 3);
  assert.equal(result.verdictStatus, "not_proven");
  assert.equal(calls.length, 0);
});

for (const scenario of ["accepted", "rejected", "invalid verdict", "bad coverage", "model failure", "shared row"] as const) {
  test(`investigation review: ${scenario}`, async t => {
    const oldEnv = process.env;
    process.env = { ...oldEnv, FAKE_MODEL: "", MISTRAL_API_KEY: "", GEMINI_API_KEY: "", DEEPSEEK_API_KEY: "mock" };
    t.after(() => { process.env = oldEnv; });
    const invoice = "LY-F2026-03811";
    const rowIds = [invoice];
    const output = {
      status: "complete", verdictStatus: "proven", verdict: "overcharged", contradiction: true,
      headline: "Invoice contested", story: "Private investigator reasoning",
      claims: [{ text: "The invoice is unpaid.", rowIds }],
      actions: [{ action: "customer_message", reason: "Review invoice", rowIds, targetIds: [invoice], template: "Bad draft!" }],
    };
    const submit = (args: unknown) => ({ name: "submit_result", args });
    if (scenario === "shared row") output.claims.push({ text: "All funds were refunded.", rowIds });
    const read = { name: "get_invoices", args: { invoiceId: invoice, why: "Check status" } };
    const decision = (verdict: string, claimId = "claim-1") =>
      submit({ verdicts: [{ claimId, verdict, reason: "Check payment status" }] });
    const turns = [
      read, submit(output),
      scenario === "shared row" ? submit({ verdicts: [
        { claimId: "claim-1", verdict: "accept", reason: "Payment pending" },
        { claimId: "claim-2", verdict: "reject", reason: "No evidence of refund" },
      ] }) : decision(scenario === "invalid verdict" ? "recheck" : scenario === "rejected" ? "reject" : "accept",
        scenario === "bad coverage" ? "other" : "claim-1"),
    ];
    const requests: { messages: { content: string }[]; tools: unknown[] }[] = [];
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
      requests.push(JSON.parse(init.body as string));
      if (scenario === "model failure" && requests.length === 3) throw new Error("No connection");
      const turn = turns.shift();
      if (!turn) throw new Error("Unexpected model invocation");
      return Response.json({
        choices: [{ message: { tool_calls: [{
          id: "t", type: "function", function: { name: turn.name, arguments: JSON.stringify(turn.args) },
        }] } }],
        usage: { prompt_tokens: 300, completion_tokens: 100, total_tokens: 400 },
      });
    });
    const events: string[] = [];
    const result = await runInvestigation({ caseId: invoice }, {
      onStep: s => events.push(`read-${s.n}`), onVerdict: v => events.push(v.status),
      onDraft: () => events.push("draft"), onRefused: () => events.push("refused"),
    });
    assert.equal(requests[2].tools.length, 1);
    assert.match(requests[2].messages[0].content, /Write only in English/);
    assert.doesNotMatch(JSON.stringify(requests[2]), /Private investigator|Bad draft/);
    assert.equal(result.tokens.total, (requests.length - Number(scenario === "model failure")) * 400);
    assert.equal(requests.length, 3);
    if (scenario === "accepted" || scenario === "shared row") {
      assert.deepEqual(events, ["read-1", "accepted", ...(scenario === "shared row" ? ["rejected"] : []), "draft"]);
      assert.equal(result.claims.length, 1);
      assert.doesNotMatch(result.story, /refunded/);
      assert.equal(result.proposals.length, 1);
      assert.ok(verifyProposal(result.proposals[0]));
      assert.match(result.proposals[0].message!, /^Hello /);
      assert.equal(result.draftTemplates[0].template, replyTemplate("invoice"));
      assert.deepEqual(Object.keys(result.draftTemplates[0].values).sort(), ["company.name", "contact.name", "invoice.number"]);
    } else {
      assert.deepEqual(result.proposals, []);
      assert.deepEqual(result.draftTemplates, []);
      if (scenario === "rejected") {
        assert.deepEqual(events, ["read-1", "rejected", "refused"]);
        assert.equal(result.claims.length, 0);
        assert.doesNotMatch(result.story, /Private investigator/);
      } else assert.equal(result.status, "not_finished");
    }
  });
}
