// DATABASE_PATH=:memory: INVESTIGATE_RUNS_PATH=/dev/null INVESTIGATE_MEMORY_PATH=/dev/null node --env-file=.env.local scripts/eval-accountant.ts
// No approvals, messages or stored runs. The expected decisions never go to a model.
import { PEOPLE, roleToTitle } from "../src/lib/access/policy.ts";
import { canUseTool } from "../src/lib/access/titles.ts";
import { runInvestigation } from "../src/lib/agent/investigate.ts";
import { getRunRecord, runWithWorkspaceMemory } from "../src/lib/agent/memory.ts";
import { resolveModelConfig } from "../src/lib/agent/model.ts";
import type { InvoiceVerdict } from "../src/lib/agent/types.ts";
import { getBrainState } from "../src/lib/db/index.ts";
import { knownLoaded } from "../src/lib/privacy/index.ts";
import { verifyProposal } from "../src/lib/sign.ts";

if (process.env.DATABASE_PATH !== ":memory:" || process.env.INVESTIGATE_RUNS_PATH !== "/dev/null"
    || process.env.INVESTIGATE_MEMORY_PATH !== "/dev/null") throw Error("Use isolated evaluation storage");
if (resolveModelConfig()?.provider !== "deepseek" || !knownLoaded()) throw Error("Require DeepSeek and privacy dictionary");

const accountant = PEOPLE.find(p => roleToTitle(p.role) === "accountant" && p.branch === "Vénissieux");
if (!accountant) throw Error("No Lyon accountant");
const expected: Record<string, InvoiceVerdict["verdict"]> = {
  "LY-F2026-03811": "proven_wrong",
  "LY-F2026-04205": "proven_wrong",
  "LY-F2025-01279": "proven_wrong",
  "LY-F2025-03662": "ask_human",
};
const ids = Object.keys(expected);
const runs = await Promise.all(Array.from({ length: 5 }, async (_, i) => {
  const workspaceId = `ws-evaluation-${i}`;
  const title = roleToTitle(accountant.role);
  const result = await runWithWorkspaceMemory({ workspaceId, actor: accountant }, () =>
    runInvestigation({ caseId: "M033418", title }, {}, getBrainState(workspaceId).settings));
  const record = getRunRecord(result.runRecordId);
  const checked = record?.agents.find(a => a.agent === "checker")?.calls === 1;
  const authorized = record?.steps.every(step => canUseTool(title, step.tool));
  const decisions = result.invoiceVerdicts ?? [];
  const scores = ids.map(id => {
    const entries = decisions.filter(d => d.invoiceId === id);
    return entries.length === 1 && entries[0].verdict === expected[id] && entries[0].rowIds.includes(id);
  });
  const correct = checked && authorized && decisions.length === ids.length && scores.every(Boolean);
  const summary = {
    run: i + 1, correct, model: result.model, status: result.status, checked, authorized, ms: result.elapsedMs,
    agents: record?.agents.map(a => [a.agent, a.calls, a.steps, a.durationMs]),
    verdicts: ids.map(id => decisions.find(d => d.invoiceId === id)?.verdict ?? "missing"),
    rejected: result.verdicts.filter(v => v.status === "rejected").map(v => v.rowIds.filter(id => ids.includes(id))),
    credit: result.proposals.filter(p => p.kind === "block_invoice").map(p => p.amountHt),
    reply: result.proposals.some(p => p.kind === "customer_message" && verifyProposal(p)),
    refundQuestion: /refund/i.test(result.question?.prompt ?? ""),
  };
  console.log(JSON.stringify(summary));
  return { correct, scores };
}));
const passed = runs.filter(r => r.correct).length;
console.log({ ids, passed, runs: runs.length, byInvoice: ids.map((_, i) => runs.filter(r => r.scores[i]).length) });
if (passed !== runs.length) process.exitCode = 1;
