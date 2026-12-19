import assert from "node:assert/strict";
import { test } from "node:test";
import { apply, initial, interpret, preview, undo } from "./brain.ts";
import { groups, queueDraft } from "./queue.ts";
import { defaults } from "./settings.ts";
import { proposalId, signProposal } from "./sign.ts";

function snapshot(settings = defaults) {
  return groups(
    [],
    (threadId, draft) =>
      signProposal({
        ...draft,
        threadId,
        id: proposalId(threadId, draft.kind, { rule: draft.rule.id }),
      }),
    settings,
  );
}

test("newest reports, nearest renewals and largest then oldest overdue balances lead", () => {
  for (const { id, cases } of snapshot()) {
    if (id === "dispatch") continue;
    assert.ok(cases.length > 1);
    for (let i = 1; i < cases.length; i++) {
      const a = cases[i - 1],
        b = cases[i];
      if (id === "quotes") assert.ok(a.date >= b.date);
      if (id === "renewals") assert.ok(a.date <= b.date);
      if (id === "reminders" || id === "billing")
        assert.ok(a.amount! >= b.amount!);
      if (id === "reminders" && a.amount === b.amount)
        assert.ok(a.date <= b.date);
    }
  }
});

test("Lyon reassignment preview matches the live invoice owners; undo restores them", () => {
  const change = { key: "lyonDisputes", value: "Paris" } as const;
  const before = snapshot().find((g) => g.id === "billing")!.cases;
  const { affected } = preview(change);
  const next = apply(initial, change);
  assert.equal(affected.length, 328);
  assert.equal(affected.length, before.length);
  const restored = undo(next);
  assert.equal(restored.version, 3);
  assert.deepEqual(restored.settings, defaults);
  for (const { id, from, to } of affected) {
    assert.equal(from, "Lyon accounting");
    assert.equal(to, "Paris accounting");
    assert.equal(queueDraft(id, next.settings)?.owner.name, to);
    assert.equal(queueDraft(id, restored.settings)?.owner.name, from);
  }
});

test("the English and French CFO examples move only invoices crossing the limit", () => {
  const change = { key: "approvalLimit", value: 4000 } as const;
  for (const text of [
    "Invoices above 4,000 euros go to the CFO, not 3,000",
    "Les factures de plus de 4000 euros passent au DAF.",
  ]) {
    assert.deepEqual(interpret(text), { kind: "change", change });
  }
  const { affected } = preview(change);
  assert.equal(affected.length, 4);
  assert.ok(
    affected.every(
      ({ amount, from, to }) =>
        amount! > 3000 && amount! <= 4000 && from === "CFO" && to !== "CFO",
    ),
  );
  assert.equal(interpret("Change the warranty to 45 days").kind, "refused");
  assert.equal(
    interpret("Change the CFO limit to 3000 or 4000").kind,
    "question",
  );
});
