// Unified model plug: DeepSeek (deepseek-flash, thinking off), Gemini, Mistral, or FAKE_MODEL=1.
// Every model prompt goes through @/lib/privacy throughGateway & maskDeep. Keys are read from process.env only.
import { maskDeep, throughGateway, type Run } from "../privacy/index.ts";

export type ModelProvider = "mistral" | "gemini" | "deepseek" | "fake";

export type ModelConfig = {
  provider: ModelProvider;
  model: string;
  key: string;
  modeLabel: string;
};

export type ChatToolDef = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type ChatToolCall = {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
};

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  tool_calls?: { id: string; type: "function"; function: { name: string; arguments: string } }[];
};

export type TokenUsage = {
  prompt: number;
  completion: number;
  total: number;
};

export type ChatTurnResult = {
  content: string;
  toolCalls: ChatToolCall[];
  model: string;
  provider: ModelProvider;
  tokens: TokenUsage;
  costUsd: number;
  maskedInTurn: number;
};

export function resolveModelConfig(): ModelConfig | null {
  if (process.env.FAKE_MODEL === "1") {
    return { provider: "fake", model: "fake-model-v1", key: "fake", modeLabel: "fake-model-v1 · simulated tool loop" };
  }
  const mistral = process.env.MISTRAL_API_KEY?.trim();
  if (mistral) {
    const model = process.env.MISTRAL_MODEL?.trim() || "mistral-small-latest";
    return { provider: "mistral", model, key: mistral, modeLabel: `${model} · Mistral tool loop` };
  }
  const gemini = process.env.GEMINI_API_KEY?.trim();
  if (gemini) {
    const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
    return { provider: "gemini", model, key: gemini, modeLabel: `${model} · Gemini tool loop` };
  }
  const deepseek = process.env.DEEPSEEK_API_KEY?.trim();
  if (deepseek) {
    const model = process.env.DEEPSEEK_MODEL?.trim() || "deepseek-flash";
    return { provider: "deepseek", model, key: deepseek, modeLabel: `${model} · DeepSeek tool loop` };
  }
  return null;
}

function safeParseJsonObj(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function callOpenAiCompatible(
  endpoint: string,
  cfg: ModelConfig,
  messages: ChatMessage[],
  tools: ChatToolDef[],
  timeoutMs: number,
  extraBody: Record<string, unknown> = {},
): Promise<{ content: string; toolCalls: ChatToolCall[]; tokens: TokenUsage; costUsd: number }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.min(20_000, timeoutMs));
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      signal: ctrl.signal,
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${cfg.key}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages,
        temperature: 0.1,
        tools: tools.map((t) => ({
          type: "function",
          function: { name: t.name, description: t.description, parameters: t.parameters },
        })),
        tool_choice: tools.length === 1 ? { type: "function", function: { name: tools[0].name } } : "auto",
        ...extraBody,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`${cfg.provider} HTTP ${res.status}: ${errText.slice(0, 120)}`);
    }
    const body = (await res.json()) as {
      choices?: {
        message?: {
          content?: string | null;
          tool_calls?: { id?: string; function?: { name?: string; arguments?: string } }[];
        };
      }[];
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    const msg = body.choices?.[0]?.message;
    const toolCalls: ChatToolCall[] = (msg?.tool_calls ?? [])
      .filter((tc) => tc.function?.name)
      .map((tc, idx) => ({
        id: tc.id || `call_${idx}_${Date.now()}`,
        name: tc.function!.name!,
        arguments: safeParseJsonObj(tc.function!.arguments ?? "{}"),
      }));
    const prompt = body.usage?.prompt_tokens ?? 0;
    const completion = body.usage?.completion_tokens ?? 0;
    const total = body.usage?.total_tokens ?? prompt + completion;
    const costUsd = (prompt * 0.15 + completion * 0.45) / 1_000_000;
    return { content: msg?.content ?? "", toolCalls, tokens: { prompt, completion, total }, costUsd };
  } finally {
    clearTimeout(timer);
  }
}

async function callGeminiWithTools(
  cfg: ModelConfig,
  messages: ChatMessage[],
  tools: ChatToolDef[],
  timeoutMs: number,
): Promise<{ content: string; toolCalls: ChatToolCall[]; tokens: TokenUsage; costUsd: number }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), Math.min(20_000, timeoutMs));
  try {
    const sys = messages.find((m) => m.role === "system")?.content ?? "";
    const contents = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.role === "tool" ? `[TOOL ${m.tool_call_id ?? ""}]\n${m.content}` : m.content }],
      }));
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent`,
      {
        method: "POST",
        signal: ctrl.signal,
        headers: { "content-type": "application/json", "x-goog-api-key": cfg.key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: sys }] },
          contents,
          tools: [{
            functionDeclarations: tools.map((t) => ({
              name: t.name,
              description: t.description,
              parameters: t.parameters,
            })),
          }],
          generationConfig: { temperature: 0.1 },
        }),
      },
    );
    if (!res.ok) throw new Error(`gemini HTTP ${res.status}`);
    const body = (await res.json()) as {
      candidates?: {
        content?: {
          parts?: { text?: string; functionCall?: { name?: string; args?: Record<string, unknown> } }[];
        };
      }[];
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const parts = body.candidates?.[0]?.content?.parts ?? [];
    const toolCalls: ChatToolCall[] = [];
    let text = "";
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.text) text += p.text;
      if (p.functionCall?.name) {
        toolCalls.push({
          id: `gem_${i}_${Date.now()}`,
          name: p.functionCall.name,
          arguments: p.functionCall.args ?? {},
        });
      }
    }
    const prompt = body.usageMetadata?.promptTokenCount ?? 0;
    const completion = body.usageMetadata?.candidatesTokenCount ?? 0;
    const costUsd = (prompt * 0.15 + completion * 0.6) / 1_000_000;
    return { content: text, toolCalls, tokens: { prompt, completion, total: prompt + completion }, costUsd };
  } finally {
    clearTimeout(timer);
  }
}

export async function chatWithTools(
  cfg: ModelConfig,
  run: Run,
  messages: ChatMessage[],
  tools: ChatToolDef[],
  timeoutMs: number,
  fakeHandler?: (maskedMessages: ChatMessage[]) => Promise<{ content: string; toolCalls: ChatToolCall[]; tokens: TokenUsage; costUsd: number }>,
): Promise<ChatTurnResult> {
  // Mask every message string deeply first so JSON structure stays untouched, then pass the newest turn text
  // through `throughGateway` so privacyReady() & exchanges(run) always enforce and log masking.
  const maskedMessages = maskDeep(messages, run);
  const lastTurnText = maskedMessages[maskedMessages.length - 1]?.content ?? "";
  let captured: { content: string; toolCalls: ChatToolCall[]; tokens: TokenUsage; costUsd: number } = {
    content: "",
    toolCalls: [],
    tokens: { prompt: 0, completion: 0, total: 0 },
    costUsd: 0,
  };

  const gw = await throughGateway(lastTurnText, run, async () => {
    if (cfg.provider === "fake") {
      if (!fakeHandler) throw new Error("fakeHandler missing");
      captured = await fakeHandler(maskedMessages);
    } else if (cfg.provider === "deepseek") {
      captured = await callOpenAiCompatible(
        "https://api.deepseek.com/chat/completions",
        cfg,
        maskedMessages,
        tools,
        timeoutMs,
        { thinking: { type: "disabled" } },
      );
    } else if (cfg.provider === "mistral") {
      captured = await callOpenAiCompatible(
        "https://api.mistral.ai/v1/chat/completions",
        cfg,
        maskedMessages,
        tools,
        timeoutMs,
      );
    } else {
      captured = await callGeminiWithTools(cfg, maskedMessages, tools, timeoutMs);
    }
    return captured.content;
  });

  return {
    content: gw.answer || captured.content,
    toolCalls: captured.toolCalls,
    model: cfg.model,
    provider: cfg.provider,
    tokens: captured.tokens,
    costUsd: captured.costUsd,
    maskedInTurn: gw.masked,
  };
}
