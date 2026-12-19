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
  const service = ids.map(id => decisions.find(d => d.invoiceId === id));
  const scores = service.map((d, j) => d?.verdict === expected[ids[j]] && d?.rowIds.includes(ids[j]));
  const raw = service.map(d => d?.investigatorVerdict ?? "missing");
  const complete = result.status !== "not_finished" && result.elapsedMs <= 40_000 && authorized;
  const originalCorrect = complete && raw.every((v, j) => v === expected[ids[j]]);
  const correct = complete && checked && scores.every(Boolean) && service.every(d => d?.review === "accepted");
  const credit = result.proposals.filter(p => p.kind === "block_invoice" && p.needsApproval && verifyProposal(p))
    .reduce((sum, p) => sum + Math.round((p.amountHt ?? 0) * 100), 0);
  const summary = {
    run: i + 1, correct, originalCorrect, model: result.model, status: result.status, checked, authorized, ms: result.elapsedMs,
    agents: record?.agents.map(a => [a.agent, a.calls, a.steps, a.durationMs]),
    raw, labeled: decisions.length, verdicts: service.map(d => d?.verdict), reviews: service.map(d => d?.review),
    disagreements: result.verdicts.filter(v => v.status === "rejected").length,
    dropped: result.droppedClaimsCount, credit: credit / 100,
    reply: result.proposals.some(p => p.kind === "customer_message" && verifyProposal(p)),
    refundQuestion: /refund/i.test(result.question?.prompt ?? ""),
    paidIdsInQuestion: ids.slice(2).every(id => result.question?.prompt.includes(id)),
  };
  console.log(JSON.stringify(summary));
  return summary;
}));
const passed = runs.filter(r => r.correct).length;
console.log({ ids, passed, runs: runs.length, rawCorrect: runs.filter(r => r.originalCorrect).length,
  credit: runs.filter(r => r.credit === 338.05).length, replies: runs.filter(r => r.reply).length,
  refundQuestions: runs.filter(r => r.refundQuestion).length });
if (passed !== runs.length) process.exitCode = 1;
