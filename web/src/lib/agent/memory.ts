// Persistent server-side store for human answers (with who, when, question) and replayable RunRecords.
// Uses AsyncLocalStorage workspace context backed by SQLite when called from API routes; keeps JSON fallback for standalone tests.
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync, writeFileSync } from "node:fs";
import type { Person } from "../access/policy.ts";
import { getWorkspaceAnswersForCase, saveWorkspaceAnswer } from "../db/index.ts";
import type { RunRecord } from "./types.ts";

export type StoredHumanAnswer = {
  questionId: string;
  caseId: string;
  question: string;
  answer: string;
  who: string;
  when: string;
};

type WsContext = { workspaceId: string; actor: Person };
const wsStore = new AsyncLocalStorage<WsContext>();

export function runWithWorkspaceMemory<T>(ctx: WsContext, fn: () => T): T {
  return wsStore.run(ctx, fn);
}

const MEM_PATH = process.env.INVESTIGATE_MEMORY_PATH || "/tmp/brevane-investigate-memory.json";
const RUNS_PATH = process.env.INVESTIGATE_RUNS_PATH || "/tmp/brevane-investigate-runs.json";

const g = globalThis as unknown as {
  __investigateMemory?: Map<string, StoredHumanAnswer>;
  __investigateRuns?: Map<string, RunRecord>;
};

function loadMemory(): Map<string, StoredHumanAnswer> {
  if (g.__investigateMemory) return g.__investigateMemory;
  const map = new Map<string, StoredHumanAnswer>();
  try {
    const raw = JSON.parse(readFileSync(/*turbopackIgnore: true*/ MEM_PATH, "utf8")) as StoredHumanAnswer[];
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (item?.questionId && item?.answer) map.set(item.questionId, item);
      }
    }
  } catch {
    // Empty on fresh boot.
  }
  g.__investigateMemory = map;
  return map;
}

function loadRuns(): Map<string, RunRecord> {
  if (g.__investigateRuns) return g.__investigateRuns;
  const map = new Map<string, RunRecord>();
  try {
    const raw = JSON.parse(readFileSync(/*turbopackIgnore: true*/ RUNS_PATH, "utf8")) as RunRecord[];
    if (Array.isArray(raw)) {
      for (const item of raw) {
        if (item?.runId) map.set(item.runId, item);
      }
    }
  } catch {
    // Empty on fresh boot.
  }
  g.__investigateRuns = map;
  return map;
}

export function saveHumanAnswer(
  caseId: string,
  questionId: string,
  answer: string,
  who = "Operator",
  question = "",
): StoredHumanAnswer {
  const ctx = wsStore.getStore();
  if (ctx) {
    const saved = saveWorkspaceAnswer(ctx.workspaceId, caseId, questionId, answer, ctx.actor);
    return {
      questionId: saved.questionId,
      caseId: saved.caseId,
      question: question.trim().slice(0, 300),
      answer: saved.answer,
      who: `${ctx.actor.name} (${saved.actorRole})`,
      when: saved.createdAt,
    };
  }
  const map = loadMemory();
  const entry: StoredHumanAnswer = {
    questionId,
    caseId,
    question: question.trim().slice(0, 300),
    answer: answer.trim().slice(0, 300),
    who: who.trim().slice(0, 80) || "Operator",
    when: new Date().toISOString(),
  };
  map.set(questionId, entry);
  try {
    writeFileSync(/*turbopackIgnore: true*/ MEM_PATH, JSON.stringify([...map.values()]), "utf8");
  } catch {
    // Read-only FS fallback.
  }
  return entry;
}

export function getHumanAnswer(questionId: string): StoredHumanAnswer | undefined {
  const ctx = wsStore.getStore();
  if (ctx) {
    const row = getWorkspaceAnswersForCase(ctx.workspaceId, "").find((r) => r.questionId === questionId);
    if (row) {
      return {
        questionId: row.questionId,
        caseId: row.caseId,
        question: "",
        answer: row.answer,
        who: `${row.actorId} (${row.actorRole})`,
        when: row.createdAt,
      };
    }
    return undefined;
  }
  return loadMemory().get(questionId);
}

export function getHumanAnswersForCase(caseId: string): StoredHumanAnswer[] {
  const ctx = wsStore.getStore();
  if (ctx) {
    return getWorkspaceAnswersForCase(ctx.workspaceId, caseId).map((r) => ({
      questionId: r.questionId,
      caseId: r.caseId,
      question: "",
      answer: r.answer,
      who: `${r.actorId} (${r.actorRole})`,
      when: r.createdAt,
    }));
  }
  return [...loadMemory().values()].filter((x) => x.caseId === caseId || x.questionId.startsWith("global:"));
}

export function saveRunRecord(record: RunRecord): void {
  const map = loadRuns();
  map.set(record.runId, record);
  if (map.size > 100) {
    const oldest = map.keys().next().value;
    if (oldest) map.delete(oldest);
  }
  try {
    writeFileSync(/*turbopackIgnore: true*/ RUNS_PATH, JSON.stringify([...map.values()]), "utf8");
  } catch {
    // Read-only FS fallback.
  }
}

export function getRunRecord(runId: string): RunRecord | undefined {
  const rec = loadRuns().get(runId);
  return rec ? { ...rec, isRecordedReplay: true } : undefined;
}

export function listRunRecords(caseId?: string): RunRecord[] {
  const all = [...loadRuns().values()].map((r) => ({ ...r, isRecordedReplay: true }));
  const filtered = caseId ? all.filter((r) => r.caseId === caseId) : all;
  return filtered.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
}

export function clearHumanMemoryForTest(): void {
  loadMemory().clear();
  loadRuns().clear();
}
