import test from "node:test";
import assert from "node:assert/strict";
import { readInvestigation } from "../components/product/stream.ts";
import {
  getDelivery,
  getInvoice,
  issueDelivery,
  issueInvoice,
} from "./approved-files.ts";
import { cap, previewAutonomy } from "./autonomy.ts";
import { groups } from "./queue.ts";
import { signProposal, verifyProposal } from "./sign.ts";
import { runInvestigation } from "./agent/investigate.ts";
import { applyGate } from "./agent/gate.ts";
import { coverageChoice, reviewHistory } from "./lead-review.ts";
import { isRefundQuestion, refundChoices } from "./refund-question.ts";
import { fill } from "./privacy/fill.ts";
import type { InvestigateStepEvent, Proposal } from "./types.ts";

test("SSE framing survives split accents and CRLF; missing results fail closed", async () => {
  const data =
    'event: step\r\ndata: {"why":"déjà","rows":[]}\r\n\r\nevent: result\r\ndata: {"claims":[],"proposals":[]}';
  const bytes = new TextEncoder().encode(data);
  const body = new ReadableStream({
    start(controller) {
      for (const b of bytes) controller.enqueue(Uint8Array.of(b));
      controller.close();
    },
  });
  const headers = { "content-type": "text/event-stream" };
  const seen: string[] = [];
  await readInvestigation(new Response(body, { headers }), (event) => {
    if (event.event === "step") assert.equal(event.data.why, "déjà");
    seen.push(event.event);
  });
  assert.deepEqual(seen, ["step", "result"]);
  await assert.rejects(
    readInvestigation(
      new Response(data.split("event: result")[0], { headers }),
      () => {},
    ),
  );
});

test("a covered disputed charge opens its source history, asks once and requires signed decisions", async () => {
  const keys = [
    "GEMINI_API_KEY",
    "DEEPSEEK_API_KEY",
    "MISTRAL_API_KEY",
    "FAKE_MODEL",
  ];
  const prior = keys.map((k) => process.env[k]);
  keys.forEach((k) => delete process.env[k]);
  try {
    const steps: InvestigateStepEvent[] = [];
    const result = await runInvestigation(
      { caseId: "M033418" },
      { onStep: (step) => steps.push(step) },
    );
    const review = reviewHistory(result, steps, "en");
    assert.equal(review.mode, "checklist");
    assert.ok(review.question);
    assert.equal(review.proposals.length, 0);
    assert.equal(review.question.prompt, "Two were already paid. Refund them?");
    assert.equal(isRefundQuestion(review.caseId, review.question, steps), true);
    assert.equal(isRefundQuestion(review.caseId, review.question, []), false);
    assert.equal(isRefundQuestion("another-case", review.question, steps), false);
    const other = { ...review.question, prompt: "Does this visit qualify?" };
    assert.equal(isRefundQuestion(review.caseId, other, steps), false);
    const live = { ...other, prompt: "Refund both paid service invoices?" };
    assert.equal(isRefundQuestion(review.caseId, live, steps), true);
    assert.equal(refundChoices.length, 3);
    for (const [index, option] of refundChoices.entries()) {
      const choice = coverageChoice(option.answer);
      assert.equal(choice, index);
      const next = reviewHistory(result, steps, "en", choice);
      assert.equal(next.question?.answered, option.answer);
      assert.equal(next.proposals.length, 3);
      assert.ok(next.proposals.every(verifyProposal));
      assert.ok(next.proposals[1].why.includes(option.answer));
    }
    assert.equal(coverageChoice("unknown"), -1);
    assert.equal(reviewHistory(result, steps, "en", 99).proposals.length, 0);
    // Four service invoices, plus the annual contract invoices the agent also labels.
    const service = ["LY-F2026-03811", "LY-F2026-04205", "LY-F2025-01279", "LY-F2025-03662"];
    assert.deepEqual(
      service.filter((id) => review.invoiceVerdicts?.some((v) => v.invoiceId === id)),
      service,
    );
    assert.equal(
      review.invoiceVerdicts?.find((v) => v.rowIds.includes("LY25-4997"))
        ?.verdict,
      "ask_human",
    );
    const ids = new Set(steps.flatMap((s) => s.rows.map((r) => r.rowId)));
    for (const id of [
      "LY-F2026-03811",
      "LY-F2026-04205",
      "LY-F2025-01279",
      "LY-F2025-03662",
      "LY25-4997",
      "M018670",
      "M018671",
    ])
      assert.ok(ids.has(id));
    for (const claim of review.claims)
      assert.ok(claim.rowIds.every((id) => ids.has(id)));
    const approved = reviewHistory(result, steps, "fr", 0);
    assert.ok(approved.question?.answered);
    assert.equal(approved.proposals.length, 3);
    assert.ok(approved.proposals.every(verifyProposal));
    assert.equal(approved.proposals[0].amountHt, 338.05);
    const evidence = approved.proposals[0].evidence.map((e) => e.rowId);
    assert.ok(evidence.includes("LY-F2026-03811"));
    assert.ok(evidence.includes("LY-F2026-04205"));
    const message = approved.proposals[2].message!;
    assert.equal(fill(message, {}).ok, false);
    assert.equal(fill("{{invoice.ammount}}", {}).ok, false);
  } finally {
    keys.forEach((k, i) => {
      if (prior[i] === undefined) delete process.env[k];
      else process.env[k] = prior[i];
    });
  }
});

test("credit only returned invoices once; reject model amounts and unresolved mask tokens", () => {
  const id = "LY-F2026-03811";
  const row = {
    rowId: id,
    file: "factures_lyon_ebp",
    branch: "Vénissieux",
    label: id,
  } as const;
  const base = { targetIds: [id], reason: "Review", rowIds: [id] };
  const gate = applyGate(
    "M033418",
    [
      {
        ...base,
        action: "block_invoice",
        targetIds: [id, id, "LY-F2026-04205"],
      },
      { ...base, action: "customer_message", template: "Avoir de 400 €." },
      { ...base, action: "customer_message", template: "Bonjour CLIENT_1" },
      {
        ...base,
        action: "customer_message",
        template:
          "Bonjour {{customer.name}}, votre facture {{invoice.number}}.",
      },
    ],
    new Map([[id, row]]),
  );
  assert.equal(gate.refused.length, 3);
  assert.equal(gate.proposals.length, 2);
  assert.equal(gate.proposals[0].amountHt, 183.05);
  assert.doesNotMatch(gate.proposals[0].title, /04205/);
  assert.equal(gate.draftTemplates.length, 1);
});

const queue = groups([], (threadId, draft) =>
  signProposal({ ...draft, id: threadId, threadId }),
);
test("a PDF is scoped to its case and a release to the intended judge room", () => {
  const invoice = queue.find((g) => g.id === "billing")!.cases[0].proposal;
  const at = new Date().toISOString();
  const receipt = issueInvoice(invoice, at)!;
  assert.ok(receipt && getInvoice(receipt));
  const reply = {
    ...invoice,
    kind: "customer_message",
    message: "Bonjour",
  } as Proposal;
  assert.equal(issueInvoice(reply, at), undefined);
  assert.throws(() =>
    issueDelivery({ ...reply, threadId: "other" }, at, "room", receipt),
  );
  const delivery = issueDelivery(reply, at, "room", receipt);
  assert.equal(getDelivery(delivery, "other"), undefined);
  assert.equal(getDelivery(delivery, "room")?.invoice, receipt);
  assert.equal(getInvoice(delivery), undefined);
});

test("first contacts, cancellations, disputes, uncertain data, duplicates and caps always require review", () => {
  const grant = { mode: "auto" as const, limit: 1000000 };
  for (const g of queue.filter((g) => g.id !== "reminders")) {
    assert.equal(
      previewAutonomy(g.cases, grant, new Set(), 0).automatic.length,
      0,
    );
  }
  const reminders = queue.find((g) => g.id === "reminders")!.cases;
  const eligible = previewAutonomy(reminders, grant, new Set(), 0);
  assert.ok(eligible.automatic.length > 0 && eligible.manual.length > 0);
  const item = reminders.find((c) => c.id === eligible.automatic[0])!;
  assert.equal(
    previewAutonomy([item], { ...grant, limit: item.amount! }, new Set(), 0)
      .automatic.length,
    0,
  );
  assert.equal(
    previewAutonomy(reminders, grant, new Set(), cap).automatic.length,
    0,
  );
  assert.equal(
    previewAutonomy([item], grant, new Set([item.proposal.id]), 0).automatic
      .length,
    0,
  );
  assert.equal(
    previewAutonomy(reminders, { ...grant, mode: "off" }, new Set(), 0)
      .automatic.length,
    0,
  );
});
