#!/usr/bin/env node
// Standalone evaluation against 12 SQL-verified Brévane cases (8 contradictions + 4 clean controls).
// Run: cd web && node --experimental-strip-types scripts/eval-investigate.mjs
import { clearHumanMemoryForTest } from "../src/lib/agent/memory.ts";
import { currentInvestigateMode, runInvestigation } from "../src/lib/agent/investigate.ts";

const CASES = [
  { id: "PLAN-2026-0087", label: "Lyon return already done + unbilled 625.39 EUR + 68s missed call", wantContradiction: true, wantKinds: ["cancel_visit", "draft_invoice", "customer_message"], wantAmountHt: 625.39 },
  { id: "PLAN-2026-0008", label: "Paris Fratelli return already done + already invoiced FA2026-013806", wantContradiction: true, wantKinds: ["cancel_visit", "customer_message"] },
  { id: "PLAN-2026-0001", label: "Lyon return done + waiting part + dual SIRET + LDU ambiguity", wantContradiction: true, wantKinds: ["cancel_visit", "draft_invoice", "customer_message"] },
  { id: "PLAN-2026-0081", label: "Lyon return done (FLUID-UNI-170 x3) + unbilled", wantContradiction: true, wantKinds: ["cancel_visit", "draft_invoice", "customer_message"] },
  { id: "PLAN-2026-0009", label: "Cross-branch stock (0 Paris, 2 Lyon) + E054 slot clash", wantContradiction: true, wantKinds: ["cancel_visit", "order_part"] },
  { id: "LY-F2026-03811", label: "Disputed Lyon invoice on active Premium RETOUR (0 EUR due)", wantContradiction: true, wantKinds: ["block_invoice", "customer_message"], wantAmountHt: 0 },
  { id: "LY-F2026-03801", label: "Disputed Lyon invoice: client misquotes Essentiel on RETOUR (0 EUR due)", wantContradiction: true, wantKinds: ["block_invoice", "customer_message"], wantAmountHt: 0 },
  { id: "CLI-30067", label: "Dual-SIRET contradiction: Paris actif vs Lyon Actif=Non", wantContradiction: true },
  { id: "PLAN-2026-0145", label: "Clean control: Paris breakdown en_cours", wantContradiction: false },
  { id: "PLAN-2026-0150", label: "Clean control: Paris breakdown en_cours", wantContradiction: false },
  { id: "PLAN-2026-0152", label: "Clean control: Paris breakdown with active Essentiel", wantContradiction: false },
  { id: "PLAN-2026-0180", label: "Clean control: Lyon breakdown with active Essentiel", wantContradiction: false },
];

clearHumanMemoryForTest();
const mode = currentInvestigateMode();
console.log(`Evaluation mode: ${mode.mode} (${mode.modeLabel})\n`);

let passed = 0;
let totalSteps = 0;
let totalMs = 0;
let totalCost = 0;
let groundedOk = 0;

for (const tc of CASES) {
  const returnedIds = new Set();
  const res = await runInvestigation(
    { caseId: tc.id, lang: "en" },
    { onStep: (s) => s.rows.forEach((r) => returnedIds.add(r.rowId)) },
  );
  const contradictionOk = res.contradiction === tc.wantContradiction;
  const kindsGot = res.proposals.map((p) => p.kind);
  const kindsOk = tc.wantKinds ? JSON.stringify(kindsGot) === JSON.stringify(tc.wantKinds) : (tc.wantContradiction || kindsGot.length === 0);
  const moneyProp = res.proposals.find((p) => p.kind === "draft_invoice" || p.kind === "block_invoice");
  const amountOk = tc.wantAmountHt === undefined || moneyProp?.amountHt === tc.wantAmountHt;
  const claimsOk = res.claims.length > 0 && res.claims.every((c) => c.rowIds.length > 0 && c.rowIds.every((id) => returnedIds.has(id)));
  const ok = contradictionOk && kindsOk && amountOk && claimsOk;

  if (ok) passed++;
  if (claimsOk) groundedOk++;
  totalSteps += res.stepsCount;
  totalMs += res.elapsedMs;
  totalCost += res.estimatedCostUsd;

  console.log(
    `[${ok ? "PASS" : "FAIL"}] ${tc.id.padEnd(15)} | steps=${res.stepsCount} | ${String(res.elapsedMs).padStart(3)}ms | ` +
    `contradiction=${res.contradiction} (want ${tc.wantContradiction}) | actions=[${kindsGot.join(",")}] | ${tc.label}`,
  );
  if (!ok) {
    console.log(`   -> details: contradictionOk=${contradictionOk}, kindsOk=${kindsOk} (got ${kindsGot}), amountOk=${amountOk} (got ${moneyProp?.amountHt}), claimsOk=${claimsOk}`);
  }
}

console.log(`\nSummary: ${passed}/${CASES.length} exact pass | ${groundedOk}/${CASES.length} 100%-row-grounded | avg steps ${(totalSteps / CASES.length).toFixed(1)} | total ${totalMs}ms | est cost $${totalCost.toFixed(4)}`);
if (passed !== CASES.length) process.exitCode = 1;
