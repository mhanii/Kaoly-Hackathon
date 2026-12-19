import { test } from "node:test";
import assert from "node:assert/strict";
import { canonical, proposalId, signProposal, verifyProposal } from "./sign.ts";
import type { Proposal } from "./types.ts";

const base: Omit<Proposal, "signature"> = {
  id: proposalId("PLAN-2026-0008", "cancel_visit", { a: 1 }), threadId: "PLAN-2026-0008", kind: "cancel_visit",
  title: "Annuler ce retour", why: "déjà fait", rule: { id: "R", text: "t" }, evidence: [], needsApproval: true,
  owner: { role: "Planification", name: "Planning" }, amountHt: 718.11,
};

test("same input, same proposal id", () => {
  assert.equal(proposalId("T", "k", { b: 2, a: 1 }), proposalId("T", "k", { a: 1, b: 2 }));
  assert.notEqual(proposalId("T", "k", { a: 1 }), proposalId("T", "k", { a: 2 }));
  assert.equal(canonical({ b: 1, a: [1, { d: 2, c: 3 }] }), '{"a":[1,{"c":3,"d":2}],"b":1}');
});

test("signature survives JSON round trip and catches tampering", () => {
  const p = signProposal(base);
  assert.ok(verifyProposal(JSON.parse(JSON.stringify(p))));
  assert.equal(verifyProposal({ ...p, amountHt: 1 }), false);
  assert.equal(verifyProposal({ ...p, signature: "00" }), false);
  assert.equal(verifyProposal({ ...p, signature: "not hex" }), false);
});

test("production refuses signing and verification without a secret", () => {
  const p = signProposal(base);
  assert.equal(verifyProposal({ ...p, signature: p.signature + "zz" }), false);
  const old = process.env;
  try {
    process.env = { ...old, NODE_ENV: "production", SIGNING_SECRET: "" };
    assert.throws(() => signProposal(base));
    assert.equal(verifyProposal(p), false);
  } finally { process.env = old; }
});
