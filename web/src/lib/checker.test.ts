import { test } from "node:test";
import assert from "node:assert/strict";
import { checkerInput, checkerSchema, matchVerdicts, type Verdict } from "./agent/checker.ts";
import { validateDraft, writerInput, writerSchema } from "./agent/writer.ts";
import { runInvestigation } from "./agent/investigate.ts";
import { verifyProposal } from "./sign.ts";
import type { AgentClaim, AgentToolRow } from "./agent/types.ts";

const row: AgentToolRow = { rowId: "a", file: "ledger", branch: "Shared", label: "Unpaid" };
const rows = new Map([["a", row], ["b", { ...row, rowId: "b", label: "Unrelated" }]]);
const claim: AgentClaim = {
  id: "one", text: "Payment pending", rowIds: ["a"],
  evidence: [{ file: "ledger", rowId: "a", quote: "Invented quote" }],
};
const claims = [claim, { ...claim, id: "two" }];
const verdicts: Verdict[] = [
  { claimId: "two", reason: "Check the ledger", verdict: "recheck" },
  { claimId: "one", reason: "Check the date", verdict: "recheck" },
];

test("checker sees only cited tool rows and the claim, with no investigator interpretation", () => {
  assert.deepEqual(checkerInput([claim], rows), [{ claimId: "one", text: claim.text, rows: [row] }]);
  for (const rowIds of [[], ["a", "missing"]]) {
    assert.throws(() => checkerInput([{ ...claim, rowIds }], rows));
  }
});

test("one verdict per claim; malformed or incomplete checks fail closed", () => {
  for (const invalid of [[], verdicts.slice(1), [...verdicts, ...verdicts], [verdicts[0], verdicts[0]]]) {
    assert.throws(() => matchVerdicts(claims, invalid, true));
  }
  assert.throws(() => checkerSchema.parse({ verdicts: [{ ...verdicts[0], reason: " " }] }));
  assert.throws(() => checkerSchema.parse({ verdicts, proposals: [] }));
  assert.deepEqual(matchVerdicts(claims, verdicts, true).map(v => v.verdict), ["recheck", "reject"]);
  assert.deepEqual(matchVerdicts(claims, verdicts, false).map(v => v.verdict), ["reject", "reject"]);
});

const values = { "invoice.amount": "40 €", "contact.name": " ", "invoice.number": "ABC" };
const draft = { reply: "Bonjour, nous vérifions la facture {{invoice.number}}.", invoiceNote: "Montant : {{invoice.amount}}" };

test("writer receives accepted text and available names only; keeps values local", () => {
  assert.deepEqual(writerInput([claim], values), {
    facts: [claim.text], variables: ["{{invoice.number}}", "{{invoice.amount}}"],
  });
  assert.throws(() => writerInput([], values));
  assert.deepEqual(validateDraft(writerSchema.parse(draft), values), draft);
});

test("both drafts block unsourced money, malformed fields and unavailable values", () => {
  for (const text of ["42", "１２", "cent euros", "€", "PERSON_2", "{{invoice.amt}}", "{{contact.name}}",
    "{{refund.amount}}", "{{invoice.amount", "{invoice.number}", "<b>Bonjour</b>"]) {
    for (const field of ["reply", "invoiceNote"]) {
      assert.throws(() => validateDraft({ ...draft, [field]: text }, values), text);
    }
  }
  assert.throws(() => writerSchema.parse({ ...draft, reply: " " }));
  assert.throws(() => writerSchema.parse({ ...draft, amount: 42 }));
});

for (const scenario of ["return", "rejected", "invalid draft", "bad coverage", "model failure", "shared row"] as const) {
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
      ...(scenario === "return" ? [decision("recheck"), read, submit(output)] : []),
      scenario === "shared row" ? submit({ verdicts: [
        { claimId: "claim-1", verdict: "accept", reason: "Payment pending" },
        { claimId: "claim-2", verdict: "reject", reason: "No evidence of refund" },
      ] }) : decision(scenario === "rejected" ? "reject" : "accept",
        scenario === "return" ? "review-claim-1" : scenario === "bad coverage" ? "other" : "claim-1"),
      submit(scenario === "invalid draft" ? { ...draft, reply: "Pay 42 €" } : draft),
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
    assert.doesNotMatch(JSON.stringify(requests[2]), /Private investigator|Bad draft/);
    assert.equal(result.tokens.total, (requests.length - Number(scenario === "model failure")) * 400);
    if (scenario === "return") {
      assert.deepEqual(events, ["read-1", "recheck", "read-2", "accepted", "draft"]);
      assert.equal(requests.length, 7);
      assert.doesNotMatch(JSON.stringify(requests.at(-1)), /Private investigator|Bad draft|factures_lyon_ebp/);
      assert.equal(result.proposals.length, 1);
      assert.ok(verifyProposal(result.proposals[0]));
      assert.match(result.proposals[0].message!, /Bonjour/);
      assert.equal(result.draftTemplates[0].template, draft.reply);
    } else {
      assert.deepEqual(result.proposals, []);
      assert.deepEqual(result.draftTemplates, []);
      assert.equal(requests.length, scenario === "invalid draft" ? 4 : 3);
      if (scenario === "shared row") {
        assert.deepEqual(events, ["read-1", "accepted", "rejected", "refused"]);
        assert.equal(result.claims.length, 1);
        assert.doesNotMatch(result.story, /refunded/);
      } else if (scenario === "rejected") {
        assert.deepEqual(events, ["read-1", "rejected", "refused"]);
        assert.equal(result.claims.length, 0);
        assert.doesNotMatch(result.story, /Private investigator/);
      } else assert.equal(result.status, "not_finished");
    }
  });
}
