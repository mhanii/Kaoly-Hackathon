import { samples } from "../src/lib/samples.ts";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

function api(path, body) {
  return JSON.parse(execFileSync("curl", ["-fsS", "http://localhost:3101/api/" + path,
    ...(body ? ["--json", "@-"] : [])], { input: JSON.stringify(body) }));
}
const { proposals } = api("thread/PLAN-2026-0008");
assert(proposals.some(p => p.kind === "customer_message" && p.message));
const decision = { proposal: proposals.find(p => p.kind === "cancel_visit"), actor: "Dispatch", decision: "approve", seen: [] };
assert.equal(api("decide", decision).action, "approved");
assert.equal(api("decide", decision).action, "duplicate_blocked");
const quote = api("note", samples.replacement);
assert(quote.proposals.some(p => p.kind === "draft_quote"));
const correction = api("note", samples.covered).proposals.find(p => p.kind === "block_invoice");
assert.equal(correction.amountHt, 0);
assert.equal(correction.lines.reduce((sum,l) => sum + l.qty*l.unitHt, 0), 198);
const missing = api("note", samples.missingPart);
assert(missing.facts.missing.some(q => q.includes("pièce")));
assert.equal(missing.proposals.length, 0);
console.log("Fratelli, devis, Lyon et pièce manquante vérifiés.");
assert.equal(quote.proposals.find(p => p.kind === "draft_invoice").amountHt, 217);
const essential = api("note", {threadId:"PLAN-2026-0170", text:"Réparé en 35 minutes."});
assert.equal(essential.proposals.find(p => p.kind === "block_invoice").amountHt, 92);
const fratelli = api("note", {threadId:"PLAN-2026-0008",text:"Compresseur changé, ça refroidit. Par contre l armoire à côté est très vieille, il faut prévoir un remplacement."});
assert.equal(fratelli.facts.replacementAdvised.what,"armoire à côté");
assert(fratelli.proposals.some(p=>p.kind==="draft_quote"));
assert(fratelli.proposals.some(p=>p.kind==="block_invoice" && p.title.includes("FA2026-013806")));
assert(!fratelli.proposals.some(p=>p.kind==="draft_invoice"));
