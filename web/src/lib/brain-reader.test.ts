import { test } from "node:test";
import assert from "node:assert/strict";
import { clarifyWithModel } from "./brain-reader.ts";
import type { Guidance } from "./brain.ts";

const fallback: Guidance = { kind: "question", en: "Which rule should change?" };

function providerEnv(t: { after(fn: () => void): void }, provider?: "DEEPSEEK" | "MISTRAL" | "GEMINI") {
  const before = process.env;
  process.env = { ...before };
  for (const key of ["DEEPSEEK_API_KEY", "MISTRAL_API_KEY", "GEMINI_API_KEY", "FAKE_MODEL"]) delete process.env[key];
  if (provider) process.env[`${provider}_API_KEY`] = "mock-key";
  t.after(() => { process.env = before; });
}

for (const provider of ["DEEPSEEK", "MISTRAL", "GEMINI"] as const) {
  test(`Brain clarification uses configured ${provider} without another provider key`, async t => {
    providerEnv(t, provider);
    let calls = 0;
    t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
      calls++;
      const body = JSON.parse(String(init.body));
      if (provider === "GEMINI") {
        assert.match(String(url), /generativelanguage\.googleapis\.com/);
        assert.equal(body.tools[0].functionDeclarations[0].name, "classify_brain_topic");
        return Response.json({ candidates: [{ content: { parts: [{ functionCall: { name: "classify_brain_topic", args: { topic: "dispute" } } }] } }] });
      }
      assert.match(String(url), provider === "DEEPSEEK" ? /api\.deepseek\.com/ : /api\.mistral\.ai/);
      assert.equal(body.tools[0].function.name, "classify_brain_topic");
      return Response.json({ choices: [{ message: { tool_calls: [{ id: "topic", type: "function", function: { name: "classify_brain_topic", arguments: '{"topic":"dispute"}' } }] } }] });
    });
    assert.deepEqual(await clarifyWithModel("Route complaints to headquarters", fallback), {
      kind: "question", en: "Should Paris or Lyon handle Lyon disputes?",
    });
    assert.equal(calls, 1);
  });
}

test("Brain clarification preserves refusals and leaves numeric policy values to validation", async t => {
  providerEnv(t, "DEEPSEEK");
  t.mock.method(globalThis, "fetch", async () => { throw new Error("must not call model"); });
  const refused: Guidance = { kind: "refused", en: "This setting is locked." };
  assert.equal(await clarifyWithModel("Change this locked setting", refused), refused);
  assert.equal(await clarifyWithModel("Set the threshold to 5000", fallback), fallback);
});

test("Brain clarification keeps its question when the model fails or is unconfigured", async t => {
  providerEnv(t);
  assert.equal(await clarifyWithModel("Route complaints to headquarters", fallback), fallback);
  process.env.DEEPSEEK_API_KEY = "mock-key";
  t.mock.method(globalThis, "fetch", async () => { throw new Error("unavailable"); });
  assert.equal(await clarifyWithModel("Route complaints to headquarters", fallback), fallback);
});

test("Brain clarification rejects a model-proposed policy value", async t => {
  providerEnv(t, "DEEPSEEK");
  t.mock.method(globalThis, "fetch", async () => Response.json({
    choices: [{ message: { tool_calls: [{ id: "topic", type: "function", function: { name: "classify_brain_topic", arguments: '{"topic":"dispute","value":5000}' } }] } }],
  }));
  assert.equal(await clarifyWithModel("Route complaints to headquarters", fallback), fallback);
});
