// Persistent server-side store for human answers resolving ambiguities (initials, dual-SIRET links, client confirmations).
import { readFileSync, writeFileSync } from "node:fs";

export type StoredHumanAnswer = {
  questionId: string;
  caseId: string;
  answer: string;
  at: string;
};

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
  return loadMap().get(questionId);
}

export function getHumanAnswersForCase(caseId: string): StoredHumanAnswer[] {
  return [...loadMap().values()].filter((x) => x.caseId === caseId || x.questionId.startsWith("global:"));
}

export function clearHumanMemoryForTest(): void {
  loadMap().clear();
}
