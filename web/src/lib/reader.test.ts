import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readNoteText } from "./reader.ts";
import type { PlanJob } from "./types.ts";

test("Gemini request uses text, inline audio and structured JSON (mock HTTP)", async t => {
  const job: PlanJob = JSON.parse(readFileSync(new URL("../brevane/plan.json", import.meta.url), "utf8")).jobs[0];
  const old = process.env;
  process.env = { ...old, GEMINI_API_KEY: "mock", GEMINI_MODEL: "" };
  t.after(() => { process.env = old; });
  const result = { transcript: "Réparé", outcome: "fixed", parts: [], missing: [] };
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert(url.endsWith("/gemini-3.8-flash:generateContent"));
    const body = JSON.parse(String(init.body));
    assert.deepEqual(body.contents[0].parts[2].inlineData, {mimeType:"audio/webm",data:"AAAA"});
    assert.equal(body.generationConfig.responseMimeType, "application/json");
    assert.equal(body.generationConfig.responseJsonSchema.properties.parts.type,"array");
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(result)}]}}]});
  });
  const reading = await readNoteText({text:"Réparé",audio:{mime:"audio/webm;codecs=opus",base64:"AAAA"}}, job, []);
  assert.equal(reading.readBy, "ai");
});
