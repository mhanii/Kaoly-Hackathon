// Shared native tool-calling harness for Investigator, Checker, and Writer.
// Handles multi-turn message history, parallel tool calls, maskDeep on every tool output,
// strict Zod output validation via `submit_result`, and clean `not_finished` exits on budget/error.
import { z } from "zod";
import { maskDeep, type Run } from "../privacy/index.ts";
import { chatWithTools, type ChatMessage, type ChatToolDef, type ModelConfig, type TokenUsage } from "./model.ts";
import { ToolArgsSchema, type ToolExecOutput } from "./tools.ts";
import type { AgentName, AgentToolName, AgentToolRow, InvestigateStepEvent, RunAgentMetrics } from "./types.ts";

export type AgentBudget = {
  maxSteps: number;
  maxMs: number;
  maxCostUsd: number;
};

export type RunAgentOptions<TOut> = {
  name: AgentName;
  system: string;
  initialUserMessage: string;
  tools: ChatToolDef[];
  outputSchema: z.ZodType<TOut>;
  budget: AgentBudget;
  run: Run;
  modelConfig: ModelConfig;
  contextCaseId?: string;
  executeToolFn?: (tool: AgentToolName, args: Record<string, unknown>, caseId?: string) => ToolExecOutput;
  onStep?: (step: InvestigateStepEvent) => void;
  fakeTurnHandler?: (
    messages: ChatMessage[],
    stepOffset: number,
  ) => Promise<{ content: string; toolCalls: { id: string; name: string; arguments: Record<string, unknown> }[]; tokens: TokenUsage; costUsd: number }>;
};

export type RunAgentResult<TOut> =
  | {
      ok: true;
      output: TOut;
      steps: InvestigateStepEvent[];
      returnedRows: Map<string, AgentToolRow>;
      metrics: RunAgentMetrics;
      maskedCount: number;
    }
  | {
      ok: false;
      status: "not_finished";
      reason: string;
      steps: InvestigateStepEvent[];
      returnedRows: Map<string, AgentToolRow>;
      metrics: RunAgentMetrics;
      maskedCount: number;
    };

export async function runAgent<TOut>(opts: RunAgentOptions<TOut>): Promise<RunAgentResult<TOut>> {
  const t0 = Date.now();
  const returnedRows = new Map<string, AgentToolRow>();
  const steps: InvestigateStepEvent[] = [];
  const tokens: TokenUsage = { prompt: 0, completion: 0, total: 0 };
  let calls = 0;
  let costUsd = 0;
  let maskedCount = 0;
  const seenCalls = new Set<string>();

  const submitTool: ChatToolDef = {
    name: "submit_result",
    description: "Submit your final structured findings once you have verified the facts across tools (or confirmed nothing is wrong, or need to ask a human).",
    parameters: z.toJSONSchema(opts.outputSchema, { target: "draft-7" }) as Record<string, unknown>,
  };

  const allTools = [...opts.tools, submitTool];
  const messages: ChatMessage[] = [
    { role: "system", content: opts.system },
    { role: "user", content: opts.initialUserMessage },
  ];

  const metrics = (): RunAgentMetrics => ({
    agent: opts.name,
    model: opts.modelConfig.model,
    calls,
    steps: steps.length,
    durationMs: Date.now() - t0,
    tokens: { ...tokens },
    costUsd: Math.round(costUsd * 100_000) / 100_000,
  });

  try {
    const maxTurns = opts.name === "checker" ? 1 : Math.max(opts.budget.maxSteps + 4, opts.budget.maxSteps * 2);
    // When the checks are used up, the agent still gets up to three turns to write its conclusion.
    let closing = 0;
    while (calls < maxTurns) {
      const concluding = steps.length >= opts.budget.maxSteps;
      if (concluding && ++closing > 3) break;
      if (concluding && closing === 1) {
        messages.push({ role: "user", content: "You have used all your checks. Conclude now with submit_result, using only rows you have read. Say plainly what stays unproven, and ask one question if a human must decide." });
      }
      const elapsed = Date.now() - t0;
      if (elapsed >= opts.budget.maxMs) {
        return { ok: false, status: "not_finished", reason: `Time budget reached (${opts.budget.maxMs} ms).`, steps, returnedRows, metrics: metrics(), maskedCount };
      }
      if (costUsd >= opts.budget.maxCostUsd) {
        return { ok: false, status: "not_finished", reason: `Cost budget reached ($${opts.budget.maxCostUsd}).`, steps, returnedRows, metrics: metrics(), maskedCount };
      }

      const turn = await chatWithTools(
        opts.modelConfig,
        opts.run,
        messages,
        concluding ? allTools.filter((t) => t.name === "submit_result") : allTools,
        opts.budget.maxMs - elapsed,
        opts.fakeTurnHandler ? (maskedMsgs) => opts.fakeTurnHandler!(maskedMsgs, steps.length) : undefined,
      );
      calls++;
      tokens.prompt += turn.tokens.prompt;
      tokens.completion += turn.tokens.completion;
      tokens.total += turn.tokens.total;
      costUsd += turn.costUsd;
      maskedCount += turn.maskedInTurn;

      // Record assistant turn into conversation history cleanly.
      if (turn.toolCalls.length > 0) {
        messages.push({
          role: "assistant",
          content: turn.content || "",
          tool_calls: turn.toolCalls.map((tc) => ({
            id: tc.id,
            type: "function",
            function: { name: tc.name, arguments: JSON.stringify(tc.arguments) },
          })),
        });
      } else {
        // Model answered without tool call — try parsing final JSON if provided, else nudge it to call submit_result.
        const raw = turn.content.trim();
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          try {
            const parsed = opts.outputSchema.safeParse(JSON.parse(jsonMatch[0]));
            if (parsed.success) {
              return { ok: true, output: parsed.data, steps, returnedRows, metrics: metrics(), maskedCount };
            }
          } catch {
            // Ask model to call submit_result cleanly.
          }
        }
        messages.push({ role: "assistant", content: raw });
        messages.push({
          role: "user",
          content: "Please call the `submit_result` tool with your verified structured findings, or call another read tool if you still need data.",
        });
        continue;
      }

      // Check if submit_result was called in this batch; also execute any parallel read tool calls first!
      const readCalls = turn.toolCalls.filter((tc) => tc.name !== "submit_result");
      const submitCalls = turn.toolCalls.filter((tc) => tc.name === "submit_result");

      for (const tc of readCalls) {
        if (steps.length >= opts.budget.maxSteps) {
          messages.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify({ error: "Step budget exhausted; call submit_result now." }) });
          continue;
        }
        if (!opts.executeToolFn) {
          messages.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify({ error: "Read tool executor unavailable." }) });
          continue;
        }
        const tStep = Date.now();
        const rawWhy = typeof tc.arguments.why === "string" && tc.arguments.why.trim() ? tc.arguments.why.trim() : `Inspect ${tc.name}`;
        const parsedArgs = ToolArgsSchema.safeParse(tc.arguments);
        if (!parsedArgs.success) {
          messages.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify({ error: "Invalid arguments" }) });
          continue;
        }
        const { why: _omitWhy, ...cleanArgs } = parsedArgs.data;
        void _omitWhy;
        const sortedSig = `${tc.name}:${JSON.stringify(Object.keys(cleanArgs).sort().map((k) => [k, cleanArgs[k as keyof typeof cleanArgs]]))}`;
        if (seenCalls.has(sortedSig)) {
          messages.push({
            role: "tool",
            tool_call_id: tc.id,
            content: JSON.stringify({ error: `Duplicate call ignored: you already ran ${tc.name} with these exact arguments. Use the rows you already received, try a different tool, or call submit_result.` }),
          });
          continue;
        }
        seenCalls.add(sortedSig);
        const out = opts.executeToolFn(tc.name as AgentToolName, parsedArgs.data, opts.contextCaseId);
        for (const r of out.rows) returnedRows.set(r.rowId, r);

        // Privacy invariant: mask every string inside tool outputs before the model sees them.
        const maskedRows = maskDeep(out.rows, opts.run);
        const maskedFound = maskDeep(out.found, opts.run);

        const stepEv: InvestigateStepEvent = {
          n: steps.length + 1,
          agent: opts.name,
          why: rawWhy,
          tool: out.tool,
          system: out.system,
          branch: out.branch,
          args: cleanArgs as Record<string, string | number | boolean>,
          rows: out.rows, // Real rows stored in server/UI step log; model only sees maskedRows below!
          found: out.found,
          ms: Date.now() - tStep,
        };
        steps.push(stepEv);
        opts.onStep?.(stepEv);

        messages.push({
          role: "tool",
          tool_call_id: tc.id,
          content: JSON.stringify({ found: maskedFound, rows: maskedRows }),
        });
      }

      if (submitCalls.length > 0) {
        const sub = submitCalls[submitCalls.length - 1];
        const parsed = opts.outputSchema.safeParse(sub.arguments);
        if (parsed.success) {
          return { ok: true, output: parsed.data, steps, returnedRows, metrics: metrics(), maskedCount };
        }
        messages.push({
          role: "tool",
          tool_call_id: sub.id,
          content: JSON.stringify({ error: `Validation failed: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}` }),
        });
      }

    }

    return { ok: false, status: "not_finished", reason: `Step budget reached (${opts.budget.maxSteps} steps).`, steps, returnedRows, metrics: metrics(), maskedCount };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Model execution failed";
    return { ok: false, status: "not_finished", reason: msg, steps, returnedRows, metrics: metrics(), maskedCount };
  }
}
