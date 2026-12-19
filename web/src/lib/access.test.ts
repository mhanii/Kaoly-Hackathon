// Tests for SQLite persistence, workspace isolation, append-only audit chain, signed cookies, and every role x action.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, beforeEach, describe, it } from "node:test";
import { apply, initial } from "./brain.ts";
import {
  PEOPLE_BY_ID,
  checkPermission,
  isRefundProposal,
  type Action,
  type Person,
} from "./access/policy.ts";
import {
  ACTOR_COOKIE,
  WS_COOKIE,
  readSession,
  sealActorCookie,
  sealWorkspaceCookie,
} from "./access/server.ts";
import {
  appendAudit,
  closeDbForTest,
  ensureWorkspace,
  getBrainState,
  getDecision,
  getDb,
  getWorkspaceAnswersForCase,
  listAudit,
  listPeople,
  saveBrainVersion,
  saveDecision,
  saveWorkspaceAnswer,
  setWorkspaceAutonomy,
  verifyAuditChain,
} from "./db/index.ts";
import { defaults } from "./settings.ts";
import { proposalId, signProposal } from "./sign.ts";
import { getHumanAnswersForCase, runWithWorkspaceMemory, saveHumanAnswer } from "./agent/memory.ts";

const tmpDir = mkdtempSync(path.join(os.tmpdir(), "churro-db-test-"));
const dbFile = path.join(tmpDir, "app.db");
process.env.DATABASE_PATH = dbFile;
process.env.SIGNING_SECRET = "test-signing-secret-0123456789abcdef";

const p = (id: string): Person => {
  const found = PEOPLE_BY_ID.get(id);
  assert.ok(found, `missing person ${id}`);
  return found;
};

const director = p("E001");     // Marion Kone (all)
const cfo = p("E002");          // Lina Poirier (all)
const acctLyon = p("E152");     // Maxime Rodriguez (Vénissieux)
const acctParis = p("E149");    // Adrien Faure (Gennevilliers)
const dispLyon = p("E040");     // Mélanie François (Vénissieux)
const dispParis = p("E037");    // Isabelle Renault (Gennevilliers)
const techLyon = p("E105");     // Sandrine Boyer (Vénissieux)
const agent = p("AG-CHURRO");   // Churro (agent)

function makeProposal(threadId: string, kind: "cancel_visit" | "block_invoice" | "draft_invoice" | "customer_message", amountHt?: number, title = "Fix") {
  return signProposal({
    id: proposalId(threadId, kind, { title, amountHt }),
    threadId,
    kind,
    title,
    why: title,
    rule: { id: "R-TEST", text: "Test rule" },
    evidence: [],
    needsApproval: true,
    owner: { role: "Finance", name: "Lyon" },
    ...(amountHt !== undefined ? { amountHt } : {}),
  });
}

beforeEach(() => {
  closeDbForTest();
  rmSync(dbFile, { force: true });
  rmSync(dbFile + "-wal", { force: true });
  rmSync(dbFile + "-shm", { force: true });
});

after(() => {
  closeDbForTest();
  rmSync(tmpDir, { recursive: true, force: true });
});

describe("RBAC matrix: every role against every action", () => {
  const ALL_ACTIONS: Action[] = [
    "view_job",
    "add_note",
    "answer_question",
    "visit_decide",
    "billing_correct",
    "reminder_decide",
    "refund_decide",
    "quote_decide",
    "brain_propose",
    "brain_approve",
    "set_autonomy",
  ];

  it("checks the full role x action matrix on Lyon cases under limit", () => {
    const expected: Record<string, Record<Action, boolean>> = {
      E105: { view_job: true, add_note: true, answer_question: false, visit_decide: false, billing_correct: false, reminder_decide: false, refund_decide: false, quote_decide: false, brain_propose: true, brain_approve: false, set_autonomy: false },
      E040: { view_job: true, add_note: true, answer_question: true, visit_decide: true, billing_correct: false, reminder_decide: false, refund_decide: false, quote_decide: true, brain_propose: true, brain_approve: false, set_autonomy: false },
      E152: { view_job: true, add_note: false, answer_question: true, visit_decide: false, billing_correct: true, reminder_decide: true, refund_decide: false, quote_decide: true, brain_propose: true, brain_approve: false, set_autonomy: false },
      E002: { view_job: true, add_note: false, answer_question: true, visit_decide: false, billing_correct: true, reminder_decide: true, refund_decide: true, quote_decide: true, brain_propose: true, brain_approve: true, set_autonomy: false },
      E001: { view_job: true, add_note: true, answer_question: true, visit_decide: true, billing_correct: true, reminder_decide: true, refund_decide: true, quote_decide: true, brain_propose: true, brain_approve: true, set_autonomy: true },
      "AG-CHURRO": { view_job: true, add_note: false, answer_question: false, visit_decide: false, billing_correct: false, reminder_decide: false, refund_decide: false, quote_decide: false, brain_propose: true, brain_approve: false, set_autonomy: false },
    };

    for (const [personId, row] of Object.entries(expected)) {
      const actor = p(personId);
      for (const action of ALL_ACTIONS) {
        const res = checkPermission(actor, action, {
          branch: "Vénissieux",
          amountHt: 500,
          assignedTechId: "E105",
          settings: defaults,
          brainChange: { key: "approvalLimit", value: 4000 },
          proposedById: "E040",
        });
        assert.equal(res.allowed, row[action], `${actor.role} (${personId}) x ${action} expected ${row[action]}, got ${res.allowed} (${res.reason})`);
      }
    }
  });

  it("enforces branch boundaries, own-job scope, euro limits, and refund ownership", () => {
    assert.equal(checkPermission(dispLyon, "visit_decide", { branch: "Gennevilliers" }).allowed, false);
    assert.equal(checkPermission(dispParis, "visit_decide", { branch: "Gennevilliers" }).allowed, true);
    assert.equal(checkPermission(acctLyon, "billing_correct", { branch: "Gennevilliers", amountHt: 100 }).allowed, false);
    assert.equal(checkPermission(acctParis, "billing_correct", { branch: "Gennevilliers", amountHt: 100 }).allowed, true);
    assert.equal(checkPermission(acctParis, "billing_correct", { branch: "Vénissieux", amountHt: 100 }).allowed, false);
    assert.equal(checkPermission(techLyon, "add_note", { branch: "Vénissieux", assignedTechId: "E104" }).allowed, false);
    assert.equal(checkPermission(techLyon, "view_job", { branch: "Vénissieux", assignedTechId: "E104" }).allowed, false);

    const overLimit = checkPermission(acctLyon, "billing_correct", { branch: "Vénissieux", amountHt: 3500, settings: defaults });
    assert.equal(overLimit.allowed, false);
    assert.match(overLimit.reason ?? "", /Finance.*3,000 euros/i);

    assert.equal(checkPermission(cfo, "billing_correct", { branch: "Gennevilliers", amountHt: 9000, settings: defaults }).allowed, true);
    assert.equal(checkPermission(acctLyon, "refund_decide", { branch: "Vénissieux", amountHt: 100 }).allowed, false);
    assert.equal(checkPermission(cfo, "refund_decide", { branch: "Vénissieux", amountHt: 100 }).allowed, true);
    assert.equal(isRefundProposal(makeProposal("LY-F2026-03811", "block_invoice", 183.05, "Issue credit note / refund")), true);
  });

  it("enforces brain rule ownership and blocks self-elevation and agent approvals", () => {
    // CFO owns money rules (approvalLimit, reminderDays), NOT lyonDisputes or renewalDays.
    assert.equal(checkPermission(cfo, "brain_approve", { brainChange: { key: "approvalLimit", value: 4000 }, proposedById: "E152" }).allowed, true);
    assert.equal(checkPermission(cfo, "brain_approve", { brainChange: { key: "approvalLimit", value: 1000 }, proposedById: "E002", settings: defaults }).allowed, false);
    assert.equal(checkPermission(cfo, "brain_approve", { brainChange: { key: "lyonDisputes", value: "Paris" }, proposedById: "E152" }).allowed, false);
    assert.equal(checkPermission(director, "brain_approve", { brainChange: { key: "lyonDisputes", value: "Paris" }, proposedById: "E001" }).allowed, true);
    assert.equal(checkPermission(agent, "brain_approve", { brainChange: { key: "reminderDays", value: 7 }, proposedById: "E002" }).allowed, false);
    assert.equal(checkPermission(acctLyon, "set_autonomy").allowed, false);
    assert.equal(checkPermission(cfo, "set_autonomy").allowed, false);
    assert.equal(checkPermission(director, "set_autonomy").allowed, true);
  });
});

describe("signed cookies and tampered role detection", () => {
  it("accepts valid signed cookies and rejects forged/swapped cookies", () => {
    const ws = "ws-11111111-2222-3333-4444-555555555555";
    const goodCookie = `${WS_COOKIE}=${sealWorkspaceCookie(ws)}; ${ACTOR_COOKIE}=${sealActorCookie("E105", ws)}`;
    const okSession = readSession({ headers: new Headers({ cookie: goodCookie }) });
    assert.equal(okSession.forged, false);
    assert.equal(okSession.actor.id, "E105");
    assert.equal(okSession.workspaceId, ws);

    // Tampered actor payload pretending to be Director.
    const fakePayload = Buffer.from(JSON.stringify({ actorId: "E001", wsId: ws })).toString("base64url");
    const origSig = sealActorCookie("E105", ws).split(".")[1];
    const forgedActor = `${WS_COOKIE}=${sealWorkspaceCookie(ws)}; ${ACTOR_COOKIE}=${fakePayload}.${origSig}`;
    const bad1 = readSession({ headers: new Headers({ cookie: forgedActor }) });
    assert.equal(bad1.forged, true);

    // Forged workspace cookie.
    const bad2 = readSession({ headers: new Headers({ cookie: `${WS_COOKIE}=ws-fake.badmac` }) });
    assert.equal(bad2.forged, true);

    // Cross-workspace actor cookie reuse.
    const otherWs = "ws-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
    const swapped = `${WS_COOKIE}=${sealWorkspaceCookie(ws)}; ${ACTOR_COOKIE}=${sealActorCookie("E001", otherWs)}`;
    const bad3 = readSession({ headers: new Headers({ cookie: swapped }) });
    assert.equal(bad3.forged, true);
  });
});

describe("SQLite persistence, workspace isolation, restart durability, and tamper detection", () => {
  it("isolates two workspaces across decisions, brain versions, human answers, and audit chains", () => {
    assert.ok(listPeople().length >= 8);
    const prop = makeProposal("PLAN-2026-0008", "cancel_visit", undefined, "Cancel visit");
    assert.equal(saveDecision("ws-alpha", prop, "approve", dispParis, "Gennevilliers", "2026-12-19T12:00:00Z"), true);
    assert.equal(saveDecision("ws-alpha", prop, "approve", dispParis, "Gennevilliers", "2026-12-19T12:00:01Z"), false);
    assert.equal(getDecision("ws-beta", prop.id), null);
    assert.equal(saveDecision("ws-beta", prop, "reject", director, "Gennevilliers", "2026-12-19T12:00:02Z"), true);

    const nextBrain = apply(initial, { key: "approvalLimit", value: 4500 });
    saveBrainVersion("ws-alpha", nextBrain, { proposedBy: "E152", approvedBy: "E002", key: "approvalLimit", previousValue: 3000, newValue: 4500 });
    assert.equal(getBrainState("ws-alpha").settings.approvalLimit, 4500);
    assert.equal(getBrainState("ws-beta").settings.approvalLimit, 3000);

    runWithWorkspaceMemory({ workspaceId: "ws-alpha", actor: director }, () => saveHumanAnswer("M033418", "q1", "Refund approved"));
    assert.equal(runWithWorkspaceMemory({ workspaceId: "ws-alpha", actor: director }, () => getHumanAnswersForCase("M033418").length), 1);
    assert.equal(runWithWorkspaceMemory({ workspaceId: "ws-beta", actor: director }, () => getHumanAnswersForCase("M033418").length), 0);

    appendAudit("ws-alpha", { id: "A-1", at: "2026-12-19T12:00:00Z", threadId: "PLAN-2026-0008", actor: "Isabelle Renault", action: "approved", summary: "ok" }, { actorId: "E037", actorRole: "dispatcher" });
    appendAudit("ws-beta", { id: "B-1", at: "2026-12-19T12:00:00Z", threadId: "PLAN-2026-0008", actor: "Marion Kone", action: "rejected", summary: "no" }, { actorId: "E001", actorRole: "director" });
    assert.equal(listAudit("ws-alpha").length, 1);
    assert.equal(listAudit("ws-beta").length, 1);
    assert.equal(verifyAuditChain("ws-alpha").ok, true);
    assert.equal(verifyAuditChain("ws-beta").ok, true);
  });

  it("keeps decisions, brain versions, autonomy, answers, and audit chain across restart", () => {
    const ws = "ws-persist-1234";
    ensureWorkspace(ws);
    setWorkspaceAutonomy(ws, "draft_only");
    const prop = makeProposal("LY-F2026-03811", "block_invoice", 183.05, "Block invoice");
    saveDecision(ws, prop, "approve", cfo, "Vénissieux", "2026-12-19T12:01:00Z");
    const nextBrain = apply(initial, { key: "reminderDays", value: 14 });
    saveBrainVersion(ws, nextBrain, { proposedBy: "E002", approvedBy: "E001", key: "reminderDays", previousValue: 1, newValue: 14 });
    saveWorkspaceAnswer(ws, "M033418", "LY25-4997", "Ask client first", director);
    appendAudit(ws, { id: "A-p1", at: "2026-12-19T12:01:00Z", threadId: "M033418", actor: "Lina Poirier", action: "approved", summary: "first" }, { actorId: "E002", actorRole: "cfo" });
    appendAudit(ws, { id: "A-p2", at: "2026-12-19T12:01:05Z", threadId: "M033418", actor: "Marion Kone", action: "approved", summary: "second" }, { actorId: "E001", actorRole: "director" });

    // Simulate process restart.
    closeDbForTest();
    assert.equal(ensureWorkspace(ws).autonomy, "draft_only");
    assert.equal(getDecision(ws, prop.id)?.decision, "approve");
    assert.equal(getBrainState(ws).settings.reminderDays, 14);
    assert.equal(getWorkspaceAnswersForCase(ws, "M033418")[0]?.answer, "Ask client first");
    const check = verifyAuditChain(ws);
    assert.equal(check.ok, true);
    assert.equal(check.count, 2);
  });

  it("blocks direct SQL update/delete via triggers and detects offline tampering in hash chain", () => {
    const ws = "ws-tamper-1234";
    appendAudit(ws, { id: "T-1", at: "2026-12-19T12:02:00Z", threadId: "t", actor: "Marion Kone", action: "approved", summary: "legit 1" }, { actorId: "E001", actorRole: "director" });
    appendAudit(ws, { id: "T-2", at: "2026-12-19T12:02:01Z", threadId: "t", actor: "Marion Kone", action: "approved", summary: "legit 2" }, { actorId: "E001", actorRole: "director" });

    const db = getDb();
    assert.throws(() => db.prepare("UPDATE audit SET summary = 'edited' WHERE id = 'T-1'").run(), /append-only/);
    assert.throws(() => db.prepare("DELETE FROM audit WHERE id = 'T-1'").run(), /append-only/);
    assert.equal(verifyAuditChain(ws).ok, true);

    // Simulate attacker opening the file offline, dropping triggers, and editing a row.
    closeDbForTest();
    const raw = new DatabaseSync(dbFile);
    raw.exec("DROP TRIGGER trg_audit_no_update; DROP TRIGGER trg_audit_no_delete;");
    raw.prepare("UPDATE audit SET summary = 'forged amount' WHERE id = 'T-1'").run();
    raw.close();

    const tampered = verifyAuditChain(ws);
    assert.equal(tampered.ok, false);
    assert.equal(tampered.brokenAtSeq, 1);
  });
});
