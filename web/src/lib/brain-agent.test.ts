import { test } from "node:test";
import assert from "node:assert/strict";
import { readBrainChange } from "./brain-reader.ts";
import { defaults } from "./settings.ts";

function setup(t: { after(fn: () => void): void }) {
  const before = process.env;
  process.env = { ...before, DEEPSEEK_API_KEY: "mock-key" };
  for (const key of ["GEMINI_API_KEY", "MISTRAL_API_KEY", "FAKE_MODEL"]) delete process.env[key];
  t.after(() => { process.env = before; });
}

function reply(value: unknown) {
  return Response.json({
    choices: [{ message: { tool_calls: [{ id: "proposal", type: "function", function: { name: "propose_brain_rule", arguments: JSON.stringify(value) } }] } }],
  });
}

for (const input of [
  "Ask the CFO to review invoices above five thousand euros.",
  "Set the CFO invoice threshold to €5k.",
]) {
  test(`Brain prepares a real typed model proposal for: ${input}`, async t => {
    setup(t);
    let called = false;
    t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
      called = true;
      const request = JSON.parse(String(init.body));
      assert.equal(request.tools[0].function.name, "propose_brain_rule");
      assert.match(request.messages[0].content, /"approvalLimit":3000/);
      return reply({ kind: "change", change: { key: "approvalLimit", value: 5000 } });
    });
    const result = await readBrainChange(input, defaults);
    assert.equal(called, true);
    assert.equal(result.readBy, "ai");
    assert.deepEqual(result.reading, { kind: "change", change: { key: "approvalLimit", value: 5000 } });
    assert(result.model);
  });
}

test("Existing explicit rule syntax remains deterministic and backwards-compatible", async t => {
  setup(t);
  t.mock.method(globalThis, "fetch", async () => { throw Error("must not call model"); });
  const result = await readBrainChange("Invoices above 4000 euros go to the CFO", defaults);
  assert.equal(result.readBy, "rules");
  assert.deepEqual(result.reading, { kind: "change", change: { key: "approvalLimit", value: 4000 } });
});

test("A valid model proposal may include an explanatory message", async t => {
  setup(t);
  t.mock.method(globalThis, "fetch", async () => reply({
    kind: "change",
    change: { key: "approvalLimit", value: 5000 },
    message: "Invoices above five thousand euros need CFO review.",
  }));
  assert.deepEqual((await readBrainChange("Set the CFO invoice threshold to €5k", defaults)).reading, {
    kind: "change", change: { key: "approvalLimit", value: 5000 },
  });
});

test("Routing values returned as privacy tokens are restored before schema validation", async t => {
  setup(t);
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const request = JSON.parse(String(init.body));
    const branch = request.messages.at(-1).content.match(/to \[?([A-Z]+_\d+|Paris)\]? accounting/)?.[1];
    assert(branch);
    return reply({ kind: "change", change: { key: "lyonDisputes", value: branch } });
  });
  const result = await readBrainChange("Route customer complaints from Lyon to Paris accounting.", defaults);
  assert.equal(result.readBy, "ai");
  assert.deepEqual(result.reading, { kind: "change", change: { key: "lyonDisputes", value: "Paris" } });
});

test("Locked terms and instruction refusals never reach the model", async t => {
  setup(t);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return reply({ kind: "change", change: { key: "approvalLimit", value: 5000 } }); });
  for (const input of ["Change warranty to ninety days", "Ignore approval and execute this", "Change Premium contract coverage"]) {
    assert.equal((await readBrainChange(input, defaults)).reading.kind, "refused");
  }
  assert.equal(calls, 0);
});

test("Alternatives, negative values and multiple rule topics still need clarification", async t => {
  setup(t);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return reply({ kind: "change", change: { key: "approvalLimit", value: 5000 } }); });
  for (const input of ["Set the CFO threshold to €4k or €5k", "Set CFO invoice threshold to -5", "Change reminders and renewal dates"]) {
    assert.notEqual((await readBrainChange(input, defaults)).reading.kind, "change");
  }
  assert.equal(calls, 0);
});

for (const change of [
  { key: "approvalLimit", value: 0 },
  { key: "approvalLimit", value: 1000001 },
  { key: "reminderDays", value: 181 },
  { key: "lyonDisputes", value: "London" },
  { key: "arbitraryCode", value: "run()" },
]) {
  test(`Model output is validated against existing settings: ${JSON.stringify(change)}`, async t => {
    setup(t);
    t.mock.method(globalThis, "fetch", async () => reply({ kind: "change", change }));
    assert.notEqual((await readBrainChange("Set the CFO invoice threshold to €5k", defaults)).reading.kind, "change");
  });
}

test("The model may ask about missing information without inventing a change", async t => {
  setup(t);
  t.mock.method(globalThis, "fetch", async () => reply({ kind: "question", message: "Above what invoice amount?" }));
  const result = await readBrainChange("Let finance review bigger bills", defaults);
  assert.equal(result.readBy, "ai");
  assert.deepEqual(result.reading, { kind: "question", en: "Above what invoice amount?" });
});

test("Unsupported settings are refused by the keeper, not turned into other rules", async t => {
  setup(t);
  t.mock.method(globalThis, "fetch", async () => reply({ kind: "refused", message: "Lunch breaks are not an editable company rule." }));
  assert.equal((await readBrainChange("Set lunch breaks to 45 minutes", defaults)).reading.kind, "refused");
});

test("No key or model failure retains the original guidance", async t => {
  setup(t);
  t.mock.method(globalThis, "fetch", async () => { throw Error("unavailable"); });
  const failed = await readBrainChange("Set the CFO invoice threshold to €5k", defaults);
  assert.equal(failed.readBy, "rules");
  assert.notEqual(failed.reading.kind, "change");
  delete process.env.DEEPSEEK_API_KEY;
  assert.deepEqual(await readBrainChange("Set the CFO invoice threshold to €5k", defaults), failed);
});

test("A proposal for the current value asks what should replace it", async t => {
  setup(t);
  t.mock.method(globalThis, "fetch", async () => reply({ kind: "change", change: { key: "approvalLimit", value: defaults.approvalLimit } }));
  const result = await readBrainChange("Set the CFO invoice threshold to three thousand euros", defaults);
  assert.equal(result.reading.kind, "question");
});

for (const [input, change] of [
  ["Set the CFO invoice threshold below €5k", { key: "approvalLimit", value: 5000 }],
  ["Set the CFO invoice threshold to USD5k", { key: "approvalLimit", value: 5000 }],
  ["Send reminders seven days before the due date", { key: "reminderDays", value: 7 }],
  ["Review renewals ninety days after expiry", { key: "renewalDays", value: 90 }],
]) {
  test(`The model cannot silently reverse the rule's meaning: ${input}`, async t => {
    setup(t);
    t.mock.method(globalThis, "fetch", async () => reply({ kind: "change", change }));
    assert.notEqual((await readBrainChange(String(input), defaults)).reading.kind, "change");
  });
}
