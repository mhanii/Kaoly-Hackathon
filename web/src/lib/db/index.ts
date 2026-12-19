// Persistent SQLite store using Node 24's built-in `node:sqlite`.
// Tables: workspaces, people, decisions, brain_versions, human_answers, audit (append-only hash chain).
import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { initial, type Brain } from "../brain.ts";
import { canonical, sha } from "../sign.ts";
import type { AuditEntry, Proposal } from "../types.ts";
import { PEOPLE, type AutonomyMode, type Person } from "../access/policy.ts";

export const GENESIS_HASH = "0".repeat(64);

export type AuditRow = AuditEntry & {
  seq: number;
  workspaceId: string;
  actorId: string | null;
  actorRole: string | null;
  prevHash: string;
  hash: string;
};

export type StoredDecision = {
  id: string;
  workspaceId: string;
  proposalId: string;
  threadId: string;
  decision: "approve" | "reject";
  kind: string;
  amountHt: number | null;
  branch: string | null;
  actorId: string;
  actorRole: string;
  proposalHash: string;
  createdAt: string;
};

export type StoredAnswer = {
  workspaceId: string;
  questionId: string;
  caseId: string;
  question: string;
  answer: string;
  actorId: string;
  actorRole: string;
  createdAt: string;
};

type DbHandle = { db: DatabaseSync; path: string };
const g = globalThis as unknown as { __churroDb?: DbHandle };

export function resolvedDbPath(): string {
  return process.env.DATABASE_PATH?.trim() || path.join(process.cwd(), ".data", "app.db");
}

function fullHash(prevHash: string, payload: Record<string, unknown>): string {
  return sha(`${prevHash}|${canonical(payload)}`, 64);
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS workspaces (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      autonomy TEXT NOT NULL DEFAULT 'supervised'
    );

    CREATE TABLE IF NOT EXISTS people (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      title TEXT NOT NULL,
      title_fr TEXT NOT NULL,
      branch TEXT NOT NULL,
      matricule TEXT,
      is_agent INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS decisions (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      proposal_id TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      decision TEXT NOT NULL,
      kind TEXT NOT NULL,
      amount_ht REAL,
      branch TEXT,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      proposal_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(workspace_id, proposal_id)
    );

    CREATE TABLE IF NOT EXISTS brain_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      version INTEGER NOT NULL,
      state_json TEXT NOT NULL,
      proposed_by TEXT,
      approved_by TEXT,
      setting_key TEXT,
      previous_value TEXT,
      new_value TEXT,
      undone INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(workspace_id, version)
    );

    CREATE TABLE IF NOT EXISTS human_answers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      workspace_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      case_id TEXT NOT NULL,
      question TEXT NOT NULL DEFAULT '',
      answer TEXT NOT NULL,
      actor_id TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(workspace_id, question_id)
    );

    CREATE TABLE IF NOT EXISTS audit (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      workspace_id TEXT NOT NULL,
      at TEXT NOT NULL,
      thread_id TEXT NOT NULL,
      actor TEXT NOT NULL,
      actor_id TEXT,
      actor_role TEXT,
      action TEXT NOT NULL,
      summary TEXT NOT NULL,
      rule_id TEXT,
      proposal_id TEXT,
      input_hash TEXT,
      model TEXT,
      prev_hash TEXT NOT NULL,
      hash TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_audit_ws_seq ON audit(workspace_id, seq);
    CREATE INDEX IF NOT EXISTS idx_decisions_ws ON decisions(workspace_id);
    CREATE INDEX IF NOT EXISTS idx_answers_ws_case ON human_answers(workspace_id, case_id);

    CREATE TRIGGER IF NOT EXISTS trg_audit_no_update
    BEFORE UPDATE ON audit
    BEGIN
      SELECT RAISE(ABORT, 'audit is append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS trg_audit_no_delete
    BEFORE DELETE ON audit
    BEGIN
      SELECT RAISE(ABORT, 'audit is append-only');
    END;
  `);

  const ansCols = db.prepare("PRAGMA table_info(human_answers)").all() as Array<Record<string, unknown>>;
  if (!ansCols.some((c) => c.name === "question")) {
    db.exec("ALTER TABLE human_answers ADD COLUMN question TEXT NOT NULL DEFAULT ''");
  }

  const upsertPerson = db.prepare(`
    INSERT INTO people (id, name, role, title, title_fr, branch, matricule, is_agent, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      role = excluded.role,
      title = excluded.title,
      title_fr = excluded.title_fr,
      branch = excluded.branch,
      matricule = excluded.matricule,
      is_agent = excluded.is_agent,
      active = 1
  `);
  for (const p of PEOPLE) {
    upsertPerson.run(p.id, p.name, p.role, p.title, p.titleFr, p.branch, p.matricule ?? null, p.isAgent ? 1 : 0);
  }
}

export function getDb(): DatabaseSync {
  const target = resolvedDbPath();
  if (g.__churroDb && g.__churroDb.path === target) return g.__churroDb.db;
  if (g.__churroDb) {
    try { g.__churroDb.db.close(); } catch { /* ignore */ }
  }
  mkdirSync(path.dirname(target), { recursive: true });
  const db = new DatabaseSync(target);
  initSchema(db);
  g.__churroDb = { db, path: target };
  return db;
}

export function closeDbForTest(): void {
  if (g.__churroDb) {
    try { g.__churroDb.db.close(); } catch { /* ignore */ }
    delete g.__churroDb;
  }
}

export function ensureWorkspace(workspaceId: string): { id: string; autonomy: AutonomyMode; createdAt: string; updatedAt: string } {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    "INSERT OR IGNORE INTO workspaces (id, created_at, updated_at, autonomy) VALUES (?, ?, ?, 'supervised')",
  ).run(workspaceId, now, now);
  const row = db.prepare("SELECT id, autonomy, created_at, updated_at FROM workspaces WHERE id = ?").get(workspaceId) as {
    id: string; autonomy: AutonomyMode; created_at: string; updated_at: string;
  };
  return { id: row.id, autonomy: row.autonomy, createdAt: row.created_at, updatedAt: row.updated_at };
}

export function setWorkspaceAutonomy(workspaceId: string, autonomy: AutonomyMode): void {
  ensureWorkspace(workspaceId);
  getDb().prepare("UPDATE workspaces SET autonomy = ?, updated_at = ? WHERE id = ?").run(autonomy, new Date().toISOString(), workspaceId);
}

export function listPeople(): Person[] {
  const rows = getDb()
    .prepare("SELECT id, name, role, title, title_fr, branch, matricule, is_agent FROM people WHERE active = 1 ORDER BY rowid")
    .all() as Array<{ id: string; name: string; role: Person["role"]; title: string; title_fr: string; branch: Person["branch"]; matricule: string | null; is_agent: number }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    role: r.role,
    title: r.title,
    titleFr: r.title_fr,
    branch: r.branch,
    ...(r.matricule ? { matricule: r.matricule } : {}),
    isAgent: r.is_agent === 1,
  }));
}

export function getPersonById(id: string): Person | null {
  const r = getDb()
    .prepare("SELECT id, name, role, title, title_fr, branch, matricule, is_agent FROM people WHERE id = ? AND active = 1")
    .get(id) as { id: string; name: string; role: Person["role"]; title: string; title_fr: string; branch: Person["branch"]; matricule: string | null; is_agent: number } | undefined;
  if (!r) return null;
  return {
    id: r.id,
    name: r.name,
    role: r.role,
    title: r.title,
    titleFr: r.title_fr,
    branch: r.branch,
    ...(r.matricule ? { matricule: r.matricule } : {}),
    isAgent: r.is_agent === 1,
  };
}

export function appendAudit(
  workspaceId: string,
  entry: AuditEntry,
  meta?: { actorId?: string | null; actorRole?: string | null },
): AuditRow {
  ensureWorkspace(workspaceId);
  const db = getDb();
  const prev = db
    .prepare("SELECT hash FROM audit WHERE workspace_id = ? ORDER BY seq DESC LIMIT 1")
    .get(workspaceId) as { hash: string } | undefined;
  const prevHash = prev?.hash ?? GENESIS_HASH;
  const actorId = meta?.actorId ?? null;
  const actorRole = meta?.actorRole ?? null;
  const hash = fullHash(prevHash, {
    id: entry.id,
    workspaceId,
    at: entry.at,
    threadId: entry.threadId,
    actor: entry.actor,
    actorId,
    actorRole,
    action: entry.action,
    summary: entry.summary,
    ruleId: entry.ruleId ?? null,
    proposalId: entry.proposalId ?? null,
    inputHash: entry.inputHash ?? null,
    model: entry.model ?? null,
  });
  const res = db
    .prepare(
      `INSERT INTO audit (id, workspace_id, at, thread_id, actor, actor_id, actor_role, action, summary, rule_id, proposal_id, input_hash, model, prev_hash, hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      entry.id,
      workspaceId,
      entry.at,
      entry.threadId,
      entry.actor,
      actorId,
      actorRole,
      entry.action,
      entry.summary,
      entry.ruleId ?? null,
      entry.proposalId ?? null,
      entry.inputHash ?? null,
      entry.model ?? null,
      prevHash,
      hash,
    );
  return {
    seq: Number(res.lastInsertRowid),
    workspaceId,
    ...entry,
    actorId,
    actorRole,
    prevHash,
    hash,
  };
}

export function listAudit(workspaceId: string, limit = 200): AuditRow[] {
  const rows = getDb()
    .prepare(
      `SELECT seq, id, workspace_id, at, thread_id, actor, actor_id, actor_role, action, summary, rule_id, proposal_id, input_hash, model, prev_hash, hash
       FROM audit WHERE workspace_id = ? ORDER BY seq ASC LIMIT ?`,
    )
    .all(workspaceId, limit) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    seq: Number(r.seq),
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    at: String(r.at),
    threadId: String(r.thread_id),
    actor: String(r.actor),
    actorId: (r.actor_id as string | null) ?? null,
    actorRole: (r.actor_role as string | null) ?? null,
    action: r.action as AuditEntry["action"],
    summary: String(r.summary),
    ...(r.rule_id ? { ruleId: String(r.rule_id) } : {}),
    ...(r.proposal_id ? { proposalId: String(r.proposal_id) } : {}),
    ...(r.input_hash ? { inputHash: String(r.input_hash) } : {}),
    ...(r.model ? { model: String(r.model) } : {}),
    prevHash: String(r.prev_hash),
    hash: String(r.hash),
  }));
}

/** Recomputes the append-only SHA-256 chain to detect any direct tampering, edits, or deletions. */
export function verifyAuditChain(workspaceId: string): { ok: boolean; count: number; brokenAtSeq?: number; reason?: string } {
  const rows = listAudit(workspaceId, 100_000);
  let expectedPrev = GENESIS_HASH;
  for (const r of rows) {
    if (r.prevHash !== expectedPrev) {
      return { ok: false, count: rows.length, brokenAtSeq: r.seq, reason: `Broken link at seq ${r.seq}: prev_hash mismatch.` };
    }
    const want = fullHash(expectedPrev, {
      id: r.id,
      workspaceId: r.workspaceId,
      at: r.at,
      threadId: r.threadId,
      actor: r.actor,
      actorId: r.actorId,
      actorRole: r.actorRole,
      action: r.action,
      summary: r.summary,
      ruleId: r.ruleId ?? null,
      proposalId: r.proposalId ?? null,
      inputHash: r.inputHash ?? null,
      model: r.model ?? null,
    });
    if (r.hash !== want) {
      return { ok: false, count: rows.length, brokenAtSeq: r.seq, reason: `Tampered payload at seq ${r.seq}: hash mismatch.` };
    }
    expectedPrev = r.hash;
  }
  return { ok: true, count: rows.length };
}

export function getDecision(workspaceId: string, proposalId: string): StoredDecision | null {
  const r = getDb()
    .prepare("SELECT * FROM decisions WHERE workspace_id = ? AND proposal_id = ?")
    .get(workspaceId, proposalId) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    proposalId: String(r.proposal_id),
    threadId: String(r.thread_id),
    decision: r.decision as "approve" | "reject",
    kind: String(r.kind),
    amountHt: r.amount_ht === null ? null : Number(r.amount_ht),
    branch: (r.branch as string | null) ?? null,
    actorId: String(r.actor_id),
    actorRole: String(r.actor_role),
    proposalHash: String(r.proposal_hash),
    createdAt: String(r.created_at),
  };
}

export function listDecisions(workspaceId: string): Record<string, "approve" | "reject"> {
  const rows = getDb()
    .prepare("SELECT proposal_id, decision FROM decisions WHERE workspace_id = ?")
    .all(workspaceId) as Array<{ proposal_id: string; decision: "approve" | "reject" }>;
  const map: Record<string, "approve" | "reject"> = {};
  for (const r of rows) map[r.proposal_id] = r.decision;
  return map;
}

export function saveDecision(
  workspaceId: string,
  proposal: Proposal,
  decision: "approve" | "reject",
  actor: Person,
  branch: string | null,
  at: string,
): boolean {
  ensureWorkspace(workspaceId);
  const id = `D-${sha(`${workspaceId}|${proposal.id}|${at}`, 12)}`;
  const hash = sha(canonical(proposal), 12);
  const res = getDb()
    .prepare(
      `INSERT OR IGNORE INTO decisions (id, workspace_id, proposal_id, thread_id, decision, kind, amount_ht, branch, actor_id, actor_role, proposal_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      workspaceId,
      proposal.id,
      proposal.threadId,
      decision,
      proposal.kind,
      proposal.amountHt ?? null,
      branch,
      actor.id,
      actor.role,
      hash,
      at,
    );
  return Number(res.changes) === 1;
}

export function getBrainState(workspaceId: string): Brain {
  ensureWorkspace(workspaceId);
  const row = getDb()
    .prepare("SELECT state_json FROM brain_versions WHERE workspace_id = ? ORDER BY version DESC LIMIT 1")
    .get(workspaceId) as { state_json: string } | undefined;
  if (!row) return initial;
  try {
    return JSON.parse(row.state_json) as Brain;
  } catch {
    return initial;
  }
}

export function saveBrainVersion(
  workspaceId: string,
  state: Brain,
  meta: { proposedBy?: string | null; approvedBy?: string | null; key?: string; previousValue?: unknown; newValue?: unknown; undone?: boolean },
): void {
  ensureWorkspace(workspaceId);
  const at = new Date().toISOString();
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO brain_versions (workspace_id, version, state_json, proposed_by, approved_by, setting_key, previous_value, new_value, undone, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      workspaceId,
      state.version,
      JSON.stringify(state),
      meta.proposedBy ?? null,
      meta.approvedBy ?? null,
      meta.key ?? null,
      meta.previousValue === undefined ? null : JSON.stringify(meta.previousValue),
      meta.newValue === undefined ? null : JSON.stringify(meta.newValue),
      meta.undone ? 1 : 0,
      at,
    );
}

export function resetBrainVersions(workspaceId: string): void {
  ensureWorkspace(workspaceId);
  getDb().prepare("DELETE FROM brain_versions WHERE workspace_id = ?").run(workspaceId);
}

export function saveWorkspaceAnswer(
  workspaceId: string,
  caseId: string,
  questionId: string,
  answer: string,
  actor: Person,
  question = "",
): StoredAnswer {
  ensureWorkspace(workspaceId);
  const now = new Date().toISOString();
  const clean = answer.trim().slice(0, 300);
  const cleanQ = question.trim().slice(0, 300);
  getDb()
    .prepare(
      `INSERT INTO human_answers (workspace_id, question_id, case_id, question, answer, actor_id, actor_role, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(workspace_id, question_id) DO UPDATE SET
         question = excluded.question,
         answer = excluded.answer,
         actor_id = excluded.actor_id,
         actor_role = excluded.actor_role,
         created_at = excluded.created_at`,
    )
    .run(workspaceId, questionId, caseId, cleanQ, clean, actor.id, actor.role, now);
  return { workspaceId, questionId, caseId, question: cleanQ, answer: clean, actorId: actor.id, actorRole: actor.role, createdAt: now };
}

export function getWorkspaceAnswersForCase(workspaceId: string, caseId: string): StoredAnswer[] {
  const rows = getDb()
    .prepare(
      "SELECT workspace_id, question_id, case_id, question, answer, actor_id, actor_role, created_at FROM human_answers WHERE workspace_id = ? AND (case_id = ? OR question_id LIKE 'global:%') ORDER BY id ASC",
    )
    .all(workspaceId, caseId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    workspaceId: String(r.workspace_id),
    questionId: String(r.question_id),
    caseId: String(r.case_id),
    question: String(r.question ?? ""),
    answer: String(r.answer),
    actorId: String(r.actor_id),
    actorRole: String(r.actor_role),
    createdAt: String(r.created_at),
  }));
}

export function listWorkspaceAnswers(workspaceId: string): StoredAnswer[] {
  const rows = getDb()
    .prepare("SELECT workspace_id, question_id, case_id, question, answer, actor_id, actor_role, created_at FROM human_answers WHERE workspace_id = ? ORDER BY id ASC")
    .all(workspaceId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    workspaceId: String(r.workspace_id),
    questionId: String(r.question_id),
    caseId: String(r.case_id),
    question: String(r.question ?? ""),
    answer: String(r.answer),
    actorId: String(r.actor_id),
    actorRole: String(r.actor_role),
    createdAt: String(r.created_at),
  }));
}

/** Wipes mutable state for ONE visitor's workspace (never affects other workspaces or audit triggers). */
export function resetWorkspaceState(workspaceId: string): void {
  const db = getDb();
  ensureWorkspace(workspaceId);
  db.prepare("DELETE FROM decisions WHERE workspace_id = ?").run(workspaceId);
  db.prepare("DELETE FROM brain_versions WHERE workspace_id = ?").run(workspaceId);
  db.prepare("DELETE FROM human_answers WHERE workspace_id = ?").run(workspaceId);
  db.prepare("UPDATE workspaces SET autonomy = 'supervised', updated_at = ? WHERE id = ?").run(new Date().toISOString(), workspaceId);
}
