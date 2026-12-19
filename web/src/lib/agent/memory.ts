// Persistent server-side store for human answers resolving ambiguities (initials, dual-SIRET links, client confirmations).
// Uses AsyncLocalStorage workspace context backed by SQLite when called from API routes; keeps JSON fallback for standalone tests.
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync, writeFileSync } from "node:fs";
import { getWorkspaceAnswersForCase, saveWorkspaceAnswer } from "../db/index.ts";
import type { Person } from "../access/policy.ts";

export type StoredHumanAnswer = {
  questionId: string;
  caseId: string;
  answer: string;
  at: string;
};

type WsContext = { workspaceId: string; actor: Person };
const wsStore = new AsyncLocalStorage<WsContext>();

export function runWithWorkspaceMemory<T>(ctx: WsContext, fn: () => T): T {
  return wsStore.run(ctx, fn);
}

const FILE_PATH = process.env.INVESTIGATE_MEMORY_PATH || "/tmp/brevane-investigate-memory.json";
const g = globalThis as unknown as { __investigateMemory?: Map<string, StoredHumanAnswer> };

function loadMap(): Map<string, StoredHumanAnswer> {
  if (g.__investigateMemory) return g.__investigateMemory;
  const map = new Map<string, StoredHumanAnswer>();
  try {
    const raw = JSON.parse(readFileSync(/*turbopackIgnore: true*/ FILE_PATH, "utf8")) as StoredHumanAnswer[];
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (item?.questionId && item?.answer) map.set(item.questionId, item);
      }
    }
  } catch {
    // First run or ephemeral container without prior state.
  }
  g.__investigateMemory = map;
  return map;
}

export function saveHumanAnswer(caseId: string, questionId: string, answer: string): StoredHumanAnswer {
  const ctx = wsStore.getStore();
  if (ctx) {
    const saved = saveWorkspaceAnswer(ctx.workspaceId, caseId, questionId, answer, ctx.actor);
    return { questionId: saved.questionId, caseId: saved.caseId, answer: saved.answer, at: saved.createdAt };
  }
  const map = loadMap();
  const entry: StoredHumanAnswer = {
    questionId,
    caseId,
    answer: answer.trim().slice(0, 300),
    at: new Date().toISOString(),
  };
  map.set(questionId, entry);
  try {
    writeFileSync(FILE_PATH, JSON.stringify([...map.values()]), "utf8");
  } catch {
    // Read-only FS fallback: in-memory map stays active for the server lifetime.
  }
  return entry;
}

export function getHumanAnswer(questionId: string): StoredHumanAnswer | undefined {
  const ctx = wsStore.getStore();
  if (ctx) {
    const row = getWorkspaceAnswersForCase(ctx.workspaceId, "").find((r) => r.questionId === questionId);
    if (row) return { questionId: row.questionId, caseId: row.caseId, answer: row.answer, at: row.createdAt };
    return undefined;
  }
  return loadMap().get(questionId);
}

export function getHumanAnswersForCase(caseId: string): StoredHumanAnswer[] {
  const ctx = wsStore.getStore();
  if (ctx) {
    return getWorkspaceAnswersForCase(ctx.workspaceId, caseId).map((r) => ({
      questionId: r.questionId,
      caseId: r.caseId,
      answer: r.answer,
      at: r.createdAt,
    }));
  }
  return [...loadMap().values()].filter((x) => x.caseId === caseId || x.questionId.startsWith("global:"));
}

export function clearHumanMemoryForTest(): void {
  loadMap().clear();
}
