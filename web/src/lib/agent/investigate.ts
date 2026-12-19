// Tool-using cross-branch investigation loop (Gemini with strict schema & row-id grounding, or fixed checklist fallback).
import { z } from "zod";
import { knownLoaded, mask, newRun, throughGateway } from "../privacy/index.ts";
import { CASE_BY_ID, DATA, linkedClientRefs, PLAN_BY_ID } from "./data.ts";
import { getHumanAnswersForCase, saveHumanAnswer } from "./memory.ts";
import { analyzeCaseDeterministic } from "./proposals.ts";
import { defaults, type Settings } from "../settings.ts";
import { executeTool, TOOL_SPECS, ToolArgsSchema, type ToolArgs } from "./tools.ts";
import type {
  AgentClaim,
  AgentQuestion,
  AgentToolName,
  AgentToolRow,
  InvestigateRequest,
  InvestigateResultEvent,
  InvestigateStartEvent,
  InvestigateStepEvent,
} from "./types.ts";

export const AGENT_BUDGET = {
  maxSteps: 12,
  maxMs: 45_000,
  maxCostUsd: 0.05,
} as const;

const CHECKLIST_LABEL = "fixed checklist, no AI";

const ToolNameEnum = z.enum([
  "get_plan",
  "get_visits",
  "get_job_sheets",
  "get_invoices",
  "get_contract",
  "get_calls",
  "get_emails",
  "get_stock_and_vans",
  "get_prices",
  "get_company_rules",
  "get_customer_links",
]);

const ModelStepSchema = z.object({
  action: z.enum(["call_tool", "finish"]),
  why: z.string().min(3).max(200),
  tool: ToolNameEnum.nullish(),
  args: ToolArgsSchema.nullish(),
  final: z.object({
    contradiction: z.boolean(),
    headline: z.string().max(180),
    story: z.string().max(1600),
    claims: z.array(z.object({
      text: z.string().max(400),
      rowIds: z.array(z.string().max(80)).max(12),
    })).max(10),
    question: z.object({
      id: z.string().max(100),
      prompt: z.string().max(300),
      options: z.array(z.string().max(120)).max(4).optional(),
      impact: z.string().max(200),
    }).nullish(),
  }).nullish(),
});

const MODEL_STEP_JSON_SCHEMA = z.toJSONSchema(ModelStepSchema, { target: "draft-7" });

const SYSTEM_PROMPT = `You are Brévane's cross-branch investigation agent.
Brévane has unmerged Paris (Sellsy, Sage 100, mobile app) and Lyon (EBP, paper slips, 3-letter initials, Excel) systems that often contradict each other.
Use ONLY the read-only tools provided to investigate the case across systems, find the truth, and stop as soon as you can explain any contradiction (or confirm nothing is wrong).

Rules:
1. Choose one tool at a time and write a concise 1-line "why" explaining what hypothesis you are testing.
2. Never repeat the exact same tool call with the same arguments.
3. For Lyon cases or return visits, remember to check: the plan, field reports (both Lyon job sheets and Paris visits if SIRET-linked), invoices (to verify if billed or "no invoice yet in the export"), contracts/equipment, Aircall missed calls, emails, stock, prices, and company rules (6-week cut-off, Essentiel/Confort/Premium coverage, return-visit labour).
4. Stop within 12 steps (usually 5-8 steps is enough).
5. When finishing:
   - Say "no invoice yet in the export", NEVER say an invoice is "lost".
   - Every claim MUST quote exact rowIds that were actually returned by tools in this run. Unverified claims are dropped.
   - Only ask ONE question in "question" if an ambiguity (e.g., duplicate 3-letter initials or dual-SIRET status mismatch) blocks certainty and has not already been answered by a human.`;

export type InvestigateHooks = {
  onStart?: (ev: InvestigateStartEvent) => void;
  onStep?: (ev: InvestigateStepEvent) => void;
  onMasked?: (input: {seen: string; masked: number}) => void;
};

export function currentInvestigateMode(): { mode: "ai" | "checklist"; modeLabel: string; model?: string } {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || !knownLoaded()) return { mode: "checklist", modeLabel: CHECKLIST_LABEL };
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  return { mode: "ai", modeLabel: `${model} · autonomous tool loop`, model };
}

export function validateClaims(
  rawClaims: { text: string; rowIds: string[] }[],
  returnedRows: Map<string, AgentToolRow>,
): { claims: AgentClaim[]; dropped: number } {
  const claims: AgentClaim[] = [];
  let dropped = 0;
  for (let idx = 0; idx < rawClaims.length; idx++) {
    const c = rawClaims[idx];
    const cleanIds = [...new Set(c.rowIds.map((r) => r.trim()).filter(Boolean))];
    // Strict invariant: must quote at least 1 rowId, and EVERY quoted rowId must have been returned by a tool.
    if (!cleanIds.length || cleanIds.some((id) => !returnedRows.has(id))) {
      dropped++;
      continue;
    }
    claims.push({
      id: `ai-claim-${idx + 1}`,
      text: c.text.trim(),
      rowIds: cleanIds,
      evidence: cleanIds.map((id) => {
        const row = returnedRows.get(id)!;
        return {
          file: row.file,
          rowId: row.rowId,
          ...(row.date ? { date: row.date } : {}),
          quote: row.quote ?? row.label,
        };
      }),
    });
  }
  return { claims, dropped };
}

async function callGeminiStep(
  key: string,
  model: string,
  promptText: string,
  timeoutMs: number,
): Promise<{ parsed: z.infer<typeof ModelStepSchema>; costUsd: number }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.min(12_000, timeoutMs));
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        signal: ctrl.signal,
        headers: { "content-type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{ role: "user", parts: [{ text: promptText }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
            responseJsonSchema: MODEL_STEP_JSON_SCHEMA,
          },
        }),
      },
    );
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const body = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const inTok = body.usageMetadata?.promptTokenCount ?? 0;
    const outTok = body.usageMetadata?.candidatesTokenCount ?? 0;
    const costUsd = (inTok * 0.15 + outTok * 0.6) / 1_000_000;
    const text = body.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    const parsed = ModelStepSchema.parse(JSON.parse(text));
    return { parsed, costUsd };
  } finally {
    clearTimeout(timer);
  }
}

function buildChecklistPlan(caseId: string): { tool: AgentToolName; args: ToolArgs; why: string }[] {
  const summary = CASE_BY_ID.get(caseId)!;
  const plan = PLAN_BY_ID.get(caseId);
  const refs = linkedClientRefs(summary.clientRef);
  const hasLyon = refs.some((r) => r.startsWith("411LY")) || summary.agency === "Vénissieux";
  const hasParis = refs.some((r) => r.startsWith("CLI-")) || summary.agency === "Gennevilliers";
  const isInvoice = summary.category === "contested_invoice";

  const steps: { tool: AgentToolName; args: ToolArgs; why: string }[] = [];
  if (plan) {
    steps.push({
      tool: "get_plan",
      args: { caseId },
      why: `Inspect scheduled ${plan.type} ${caseId} and check technician ${plan.technicien} for slot clashes.`,
    });
  }
  if (hasLyon) {
    steps.push({
      tool: "get_job_sheets",
      args: { clientRef: summary.clientRef },
      why: `Check Lyon paper job sheets for ${summary.clientRef} to see if work was already completed or typed late.`,
    });
  }
  if (hasParis) {
    steps.push({
      tool: "get_visits",
      args: { clientRef: summary.clientRef },
      why: `Check Paris mobile field app reports for ${summary.clientRef}.`,
    });
  }
  steps.push({
    tool: "get_invoices",
    args: isInvoice ? { invoiceId: caseId } : { clientRef: summary.clientRef },
    why: isInvoice
      ? `Inspect disputed Lyon EBP invoice ${caseId} and its linked visit.`
      : `Verify in Sage/EBP whether completed work was already invoiced or missing from export.`,
  });
  steps.push({
    tool: "get_contract",
    args: { clientRef: summary.clientRef, ...(plan?.equipement_id ? { equipmentId: plan.equipement_id } : {}) },
    why: `Check maintenance contract tier (Essentiel/Confort/Premium) and equipment commissioning date.`,
  });
  steps.push({
    tool: "get_calls",
    args: { clientRef: summary.clientRef },
    why: `Check Aircall logs for missed customer follow-up calls.`,
  });
  if (isInvoice || DATA.emails.some((e) => refs.includes(e.matchedRef) || e.matchedRef === caseId)) {
    steps.push({
      tool: "get_emails",
      args: isInvoice ? { invoiceId: caseId } : { clientRef: summary.clientRef },
      why: `Read customer emails in shared mailboxes for disputes or cancellation notes.`,
    });
  }
  if (plan?.piece_attendue) {
    steps.push({
      tool: "get_stock_and_vans",
      args: { partRef: plan.piece_attendue, technicianId: plan.technicien },
      why: `Compare Paris vs Lyon warehouse stock and van stock for ${plan.piece_attendue}.`,
    });
    steps.push({
      tool: "get_prices",
      args: { partRef: plan.piece_attendue, agency: summary.agency },
      why: `Load catalogue sell price for ${plan.piece_attendue} and ${summary.agency} 2026 rate card.`,
    });
  } else if (isInvoice) {
    steps.push({
      tool: "get_prices",
      args: { agency: summary.agency },
      why: `Load 2026 rate card and parts catalogue to verify billed invoice total.`,
    });
  }
  steps.push({
    tool: "get_customer_links",
    args: { clientRef: summary.clientRef, caseId },
    why: `Cross-check Paris Sellsy vs Lyon EBP by SIRET, staff initials, and stored human answers.`,
  });
  steps.push({
    tool: "get_company_rules",
    args: { topic: "all" },
    why: `Apply company rules: contract cover, return-visit labour waiver, and 6-week billing cut-off.`,
  });
  return steps.slice(0, AGENT_BUDGET.maxSteps);
}

export async function runInvestigation(
  req: InvestigateRequest,
  hooks: InvestigateHooks = {},
  settings: Settings = defaults,
): Promise<InvestigateResultEvent> {
  const t0 = Date.now();
  const summary = CASE_BY_ID.get(req.caseId);
  if (!summary) {
    throw new Error(`Unknown caseId: ${req.caseId}`);
  }
  if (req.humanAnswer?.questionId && req.humanAnswer?.answer?.trim()) {
    saveHumanAnswer(req.caseId, req.humanAnswer.questionId, req.humanAnswer.answer);
  }

  const lang = req.lang ?? "en";
  const key = process.env.GEMINI_API_KEY?.trim();
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const returnedRows = new Map<string, AgentToolRow>();
  let stepsCount = 0;
  let estimatedCostUsd = 0;

  const recordRows = (rows: AgentToolRow[]) => {
    for (const r of rows) returnedRows.set(r.rowId, r);
  };

  if (key && knownLoaded()) {
    const privacy = newRun();
    const name = mask(summary.clientName, privacy);
    hooks.onStart?.({
      caseId: req.caseId,
      mode: "ai",
      modeLabel: `${model} · autonomous tool loop`,
      startedAt: new Date(t0).toISOString(),
    });
    const history: { n: number; why: string; tool: string; args: ToolArgs; found: string; rows: AgentToolRow[] }[] = [];
    const seenCalls = new Set<string>();

    try {
      while (stepsCount < AGENT_BUDGET.maxSteps) {
        const elapsed = Date.now() - t0;
        if (elapsed >= AGENT_BUDGET.maxMs || estimatedCostUsd >= AGENT_BUDGET.maxCostUsd) {
          break;
        }
        const answers = getHumanAnswersForCase(req.caseId);
        const prompt = JSON.stringify({
          case: summary,
          language: lang,
          stepBudgetRemaining: AGENT_BUDGET.maxSteps - stepsCount,
          humanAnswers: answers,
          toolsAvailable: TOOL_SPECS,
          stepsExecutedSoFar: history.map((h) => ({
            n: h.n,
            tool: h.tool,
            args: h.args,
            found: h.found,
            returnedRows: h.rows.map((r) => ({ rowId: r.rowId, file: r.file, branch: r.branch, date: r.date, label: r.label, quote: r.quote })),
          })),
        });

        // Fail closed even on a partial dictionary match for the structured sender.
        if (summary.clientName && !/^CLIENT_\d+$/.test(name.text)) throw Error("Unknown sender");
        let costUsd = 0;
        let seen = "";
        const exchange = await throughGateway(prompt, privacy, async (masked) => {
          if (masked.includes(summary.clientName)) throw Error("Unmasked sender");
          const step = await callGeminiStep(key, model, masked, AGENT_BUDGET.maxMs - elapsed);
          costUsd = step.costUsd;
          seen = masked;
          return JSON.stringify(step.parsed);
        });
        hooks.onMasked?.({seen, masked: exchange.masked});
        const parsed = ModelStepSchema.parse(JSON.parse(exchange.answerMasked));
        estimatedCostUsd += costUsd;

        if (parsed.action === "finish" && parsed.final) {
          const det = analyzeCaseDeterministic(req.caseId, returnedRows, lang, settings);
          const { claims: aiClaims, dropped } = validateClaims(parsed.final.claims, returnedRows);
          const finalClaims = aiClaims.length ? aiClaims : det.claims;
          const answeredIds = new Set(getHumanAnswersForCase(req.caseId).map((a) => a.questionId));
          const aiQuestion = parsed.final.question && !answeredIds.has(parsed.final.question.id)
            ? { ...parsed.final.question }
            : undefined;
          const question: AgentQuestion | undefined = det.question ?? aiQuestion;
          return {
            caseId: req.caseId,
            mode: "ai",
            modeLabel: `${model} · autonomous tool loop`,
            model,
            contradiction: det.proposals.length > 0 ? true : parsed.final.contradiction,
            headline: parsed.final.headline || det.headline,
            story: parsed.final.story || det.story,
            claims: finalClaims,
            droppedClaimsCount: dropped,
            proposals: det.proposals,
            ...(question ? { question } : {}),
            stepsCount,
            elapsedMs: Date.now() - t0,
            estimatedCostUsd: Math.round(estimatedCostUsd * 10_000) / 10_000,
            budget: AGENT_BUDGET,
          };
        }

        if (parsed.action === "call_tool" && parsed.tool) {
          const args = parsed.args ?? {};
          const sig = `${parsed.tool}:${JSON.stringify(args)}`;
          if (seenCalls.has(sig)) break;
          seenCalls.add(sig);
          const stepStart = Date.now();
          const out = executeTool(parsed.tool, args, req.caseId);
          stepsCount++;
          recordRows(out.rows);
          const stepEv: InvestigateStepEvent = {
            n: stepsCount,
            why: parsed.why,
            tool: out.tool,
            system: out.system,
            branch: out.branch,
            args,
            rows: out.rows,
            found: out.found,
            ms: Date.now() - stepStart,
          };
          history.push({ n: stepsCount, why: parsed.why, tool: out.tool, args, found: out.found, rows: out.rows });
          hooks.onStep?.(stepEv);
          continue;
        }
        break;
      }

      // If the loop hit budget before finishing, complete any missing checks via deterministic tools and synthesize honestly.
      if (stepsCount > 0) {
        const det = analyzeCaseDeterministic(req.caseId, returnedRows, lang, settings);
        return {
          caseId: req.caseId,
          mode: "ai",
          modeLabel: `${model} · autonomous tool loop`,
          model,
          contradiction: det.contradiction,
          headline: det.headline,
          story: det.story,
          claims: det.claims,
          droppedClaimsCount: 0,
          proposals: det.proposals,
          ...(det.question ? { question: det.question } : {}),
          stepsCount,
          elapsedMs: Date.now() - t0,
          estimatedCostUsd: Math.round(estimatedCostUsd * 10_000) / 10_000,
          budget: AGENT_BUDGET,
        };
      }
    } catch {
      // Fall through to deterministic fixed checklist mode if Gemini fails or times out.
    }
  }

  // Deterministic fixed checklist mode (never pretends to be AI).
  if (stepsCount === 0) {
    hooks.onStart?.({
      caseId: req.caseId,
      mode: "checklist",
      modeLabel: CHECKLIST_LABEL,
      startedAt: new Date(t0).toISOString(),
    });
  }
  const checklist = buildChecklistPlan(req.caseId);
  for (const item of checklist) {
    if (stepsCount >= AGENT_BUDGET.maxSteps || Date.now() - t0 >= AGENT_BUDGET.maxMs) break;
    const stepStart = Date.now();
    const out = executeTool(item.tool, item.args, req.caseId);
    stepsCount++;
    recordRows(out.rows);
    hooks.onStep?.({
      n: stepsCount,
      why: item.why,
      tool: out.tool,
      system: out.system,
      branch: out.branch,
      args: item.args,
      rows: out.rows,
      found: out.found,
      ms: Date.now() - stepStart,
    });
  }

  const det = analyzeCaseDeterministic(req.caseId, returnedRows, lang, settings);
  return {
    caseId: req.caseId,
    mode: "checklist",
    modeLabel: CHECKLIST_LABEL,
    contradiction: det.contradiction,
    headline: det.headline,
    story: det.story,
    claims: det.claims,
    droppedClaimsCount: 0,
    proposals: det.proposals,
    ...(det.question ? { question: det.question } : {}),
    stepsCount,
    elapsedMs: Date.now() - t0,
    estimatedCostUsd: 0,
    budget: AGENT_BUDGET,
  };
}
