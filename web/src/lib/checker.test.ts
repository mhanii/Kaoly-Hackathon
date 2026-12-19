import { test } from "node:test";
import assert from "node:assert/strict";
import { checkerInput, checkerSchema, matchVerdicts, type Verdict } from "./agent/checker.ts";
import { validateDraft, writerInput, writerSchema } from "./agent/writer.ts";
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
