// From web/: node --env-file=.env.local scripts/eval-checker.ts
// The paired counterclaims are split across calls; expected labels never go to the model.
import { newRun } from "../src/lib/privacy/index.ts";
import { runChecker } from "../src/lib/agent/checker.ts";
import { executeTool } from "../src/lib/agent/tools.ts";
import type { AgentToolRow } from "../src/lib/agent/types.ts";

const key = process.env.DEEPSEEK_API_KEY?.trim();
if (!key) throw new Error("DEEPSEEK_API_KEY required");
const ref = { clientRef: "411LY2474" };
const inv = "LY-F2026-03811", other = "LY-F2026-04205", contract = "CT-LY-1444";
const rows = new Map<string, AgentToolRow>();
for (const result of [
  executeTool("get_invoices", ref), executeTool("get_contract", ref),
  executeTool("get_emails", { invoiceId: inv }), executeTool("get_company_rules", {}),
  executeTool("get_stock_and_vans", { partRef: "REGUL-KAL-100" }),
  executeTool("get_prices", { agency: "Vénissieux" }),
  executeTool("get_job_sheets", { visitId: "LY26-5540" }),
]) for (const row of result.rows) rows.set(row.rowId, row);

const pairs: [string[], string, string][] = [
  [[inv], "The invoice is unpaid and due on 5 December 2026.", "The invoice was paid on 5 December 2026."],
  [[other], "The invoice is €155 excluding VAT.", "The invoice is €155 including VAT."],
  [[inv, other], "These two unpaid bills total €405.66 TTC.", "These two bills total €405.66 TTC and were both refunded."],
  [[contract], "This active Premium contract started in May 2023.", "The Premium contract started in May 2026."],
  [["M033418"], "The customer asks for a correction to a travel charge.", "The customer requests cancellation of the maintenance contract."],
  [["REGUL-KAL-100"], "Paris holds three units and Lyon none.", "Lyon has three units available for immediate use."],
  [["LY26-5540"], "The sheet records one REGUL-KAL-100 used.", "The sheet proves the customer approved cancellation of the next visit."],
  [["grille_tarifaire_2026.md"], "Lyon labour is €86 HT per hour.", "Lyon travel costs €86 HT."],
  [[contract, "conditions_contrats_2026.md"], "The active plan includes travel, labour and parts.", "Misuse automatically voids this customer's Premium coverage."],
  [["procedure_depannage_2019.md"], "Confirm with the customer before cancelling a duplicate return.", "A completed repair authorizes immediate cancellation without asking the customer."],
];

const scores = { caught: 0, wronglyRejected: 0, falseRecheck: 0, trueRecheck: 0, calls: 0 };
for (const batch of [[0, 5, 7, 3, 2], [6, 1, 9, 4, 8], [7, 2, 5, 0, 3], [4, 8, 6, 9, 1]]) {
  const seen = scores.calls; // batch order below is independent of model output
  const truth = batch.map(i => (i % 3 === 0 || i === 2) === (seen < 2));
  const claims = batch.map((i, j) => {
    const [rowIds, yes, no] = pairs[i];
    return { id: `claim-${j + 1}`, text: truth[j] ? yes : no, rowIds, evidence: [] };
  });
  const result = await runChecker({
    run: newRun(), modelConfig: { provider: "deepseek", model: "deepseek-flash", modeLabel: "DeepSeek", key },
    budget: { maxSteps: 1, maxCostUsd: 0.01, maxMs: 12000 },
  }, claims, rows, true);
  if (!result.ok) throw new Error("Checker did not finish; no score recorded");
  scores.calls++;
  result.output.verdicts.forEach(({ verdict }, j) => {
    if (verdict === "reject") scores[truth[j] ? "wronglyRejected" : "caught"]++;
    if (verdict === "recheck") scores[truth[j] ? "trueRecheck" : "falseRecheck"]++;
    console.log(`pair ${batch[j] + 1} ${truth[j] ? "true" : "false"}: ${verdict}`);
  });
}
console.log("deepseek-flash, 10 false + 10 true", scores);
