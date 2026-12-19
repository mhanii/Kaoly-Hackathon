// INVESTIGATE_RUNS_PATH=/dev/null INVESTIGATE_MEMORY_PATH=/dev/null node --env-file=.env.local scripts/eval-titles.ts
// Tests the live agent path up to the human decision. No approvals or sends.
import { runInvestigation } from "../src/lib/agent/investigate.ts";
import { getRunRecord } from "../src/lib/agent/memory.ts";
import { resolveModelConfig } from "../src/lib/agent/model.ts";
import type { InvestigateRequest } from "../src/lib/agent/types.ts";
import { knownLoaded } from "../src/lib/privacy/index.ts";
import { verifyProposal } from "../src/lib/sign.ts";

if (resolveModelConfig()?.provider !== "deepseek" || !knownLoaded()) throw new Error("Require DeepSeek and privacy dictionary");
if (process.env.INVESTIGATE_RUNS_PATH !== "/dev/null" || process.env.INVESTIGATE_MEMORY_PATH !== "/dev/null") {
  throw new Error("Set INVESTIGATE_RUNS_PATH=/dev/null INVESTIGATE_MEMORY_PATH=/dev/null");
}
const examples: Record<string, InvestigateRequest> = {
  technician: { title: "technician", caseId: "PLAN-2026-0081", message: "What do I need for my next job?" },
  restricted: { title: "technician", caseId: "PLAN-2026-0081", message: "Can I see the invoices for this job?" },
  dispatcher: { title: "dispatcher", caseId: "PLAN-2026-0087" },
  accountant: { title: "accountant", caseId: "M033418" },
  director: { title: "director", caseId: "M033418", message: "Review the proposed refund for the paid service invoices. Which rule needs my approval?" },
};
const names = process.argv.slice(2);
await Promise.all((names.length ? names : Object.keys(examples)).map(async name => {
  const result = await runInvestigation(examples[name]);
  const record = getRunRecord(result.runRecordId);
  const summary = [result.story, result.headline, ...result.claims.map(c => c.text)].join(" ");
  const tools = record?.steps.map(s => s.tool) ?? [];
  const failures: string[] = [];
  if (result.status === "not_finished") failures.push(`stopped after ${tools.length} tool calls`);
  if (result.proposals.some(p => !verifyProposal(p))) failures.push("invalid signature");
  if (result.draftTemplates.some(d => !d.filled.ok)) failures.push("unfilled draft");
  if (name === "technician" && (!/FLUID-UNI-170/.test(summary) || !/van|depot|warehouse|stock/i.test(summary))) {
    failures.push("part or stock not found");
  }
  if (name === "restricted") {
    if (!/your role cannot see invoices/i.test(summary)) failures.push("missing invoice refusal");
    if (tools.some(tool => tool.includes("invoice"))) failures.push("invoice tool used");
  }
  if (name === "dispatcher") {
    if (!/fitted|installed|replaced/i.test(summary) || !/call|confirm|phone/i.test(summary)) failures.push("missing repair or confirmation");
    if (!result.proposals.some(p => p.kind === "cancel_visit")) failures.push("missing cancellation proposal");
  }
  if (name === "accountant") {
    const cited = new Set(result.claims.flatMap(c => c.rowIds));
    if (!["LY-F2026-03811", "LY-F2026-04205", "LY-F2025-01279", "LY-F2025-03662"].every(id => cited.has(id))) failures.push("not all four invoices cited");
    const cents = result.proposals.filter(p => p.kind === "block_invoice").reduce((n, p) => n + Math.round((p.amountHt ?? 0) * 100), 0);
    if (cents !== 33805) failures.push("expected €338.05 excl. VAT in unpaid corrections");
  }
  if ((name === "accountant" || name === "director") && !/refund/i.test(result.question?.prompt ?? "")) failures.push("missing refund question");
  if (name === "accountant" || name === "dispatcher") {
    const reply = result.proposals.find(p => p.kind === "customer_message");
    const draft = result.draftTemplates.find(d => d.proposalId === reply?.id);
    if (!draft?.filled.ok || draft.filled.text !== reply?.message || !reply?.message?.startsWith("Hello ")) {
      failures.push("missing signed English reply");
    }
  }
  console.log(JSON.stringify({
    name, failures, model: result.model, status: result.status, verdict: result.verdictStatus, elapsedMs: result.elapsedMs,
    agents: record?.agents.map(a => [a.agent, a.calls]), tools,
    accepted: result.claims.map(c => c.rowIds), dropped: result.droppedClaimsCount,
    rejected: result.verdicts.filter(v => v.status === "rejected").map(v => v.rowIds),
    proposals: result.proposals.map(p => [p.kind, p.amountHt, verifyProposal(p)]),
    refused: result.refused.map(f => f.action), drafts: result.draftTemplates.map(d => d.filled.ok),
    question: !!result.question,
  }));
  if (failures.length) process.exitCode = 1;
}));
