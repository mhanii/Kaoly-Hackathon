import { test } from "node:test";
import assert from "node:assert/strict";
import { chatWithBrain } from "./brain-agent.ts";
import { defaults } from "./settings.ts";

function setup(t: { after(fn: () => void): void }) {
  const before = process.env;
  process.env = { ...before, DEEPSEEK_API_KEY: "mock-key" };
  for (const key of ["GEMINI_API_KEY", "MISTRAL_API_KEY", "FAKE_MODEL"]) delete process.env[key];
  t.after(() => { process.env = before; });
}
function tool(name: string, value: unknown) {
  return Response.json({ choices: [{ message: { tool_calls: [{ id: name, type: "function", function: { name, arguments: JSON.stringify(value) } }] } }] });
}

test("Brain uses the shared read-tool loop to answer a question", async t => {
  setup(t);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (++calls === 1) return tool("get_company_rules", { why: "Read the current company rules", topic: "all" });
    assert(body.messages.some((message: { role: string }) => message.role === "tool"));
    return tool("submit_result", { kind: "answer", message: "Lyon accounting currently handles Lyon disputes." });
  });
  const result = await chatWithBrain("Who handles Lyon disputes?", defaults);
  assert.equal(result.reading.kind, "answer");
  assert.equal(result.readBy, "ai");
  assert.deepEqual(result.checks, ["get_company_rules"]);
  assert.equal(calls, 2);
});

test("Brain reads current rules and prepares, but does not apply, a change", async t => {
  setup(t);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => ++calls === 1
    ? tool("get_company_rules", { why: "Check the current approval rule", topic: "billing" })
    : tool("submit_result", { kind: "change", message: "Review this change to €5,000.", change: { key: "approvalLimit", value: 5000 } }));
  const result = await chatWithBrain("Set the CFO threshold to €5k", defaults);
  assert.deepEqual(result.reading, { kind: "change", change: { key: "approvalLimit", value: 5000 } });
  assert.equal(defaults.approvalLimit, 3000);
});

test("Conversation context reaches the agent and source locks still prevent changes", async t => {
  setup(t);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    assert.match(body.messages[1].content, /Earlier question/);
    return ++calls === 1
      ? tool("get_company_rules", { why: "Read the source policies", topic: "contract" })
      : tool("submit_result", { kind: "change", message: "Proposed change", change: { key: "approvalLimit", value: 5000 } });
  });
  const result = await chatWithBrain("Change Premium contract coverage", defaults, { messages: [{ role: "user", content: "Earlier question" }] });
  assert.equal(result.reading.kind, "refused");
});
