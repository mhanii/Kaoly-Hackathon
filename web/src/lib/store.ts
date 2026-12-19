"use client";
// Browser session: what happened during the demo. localStorage + BroadcastChannel keep two tabs in step.
import { useCallback, useSyncExternalStore } from "react";
import type { AuditEntry, NoteResult, Proposal, ThreadEvent } from "./types";
import type { ApprovedDocument } from "./reply-document";

export type Decision = "approve" | "reject";
export type SessionState = {
  /** New events per thread id (notes, decisions), added on top of the thread from the data. */
  events: Record<string, ThreadEvent[]>;
  /** Proposals per thread id that came from notes. */
  proposals: Record<string, Proposal[]>;
  /** Latest note result per thread id (what was understood, what is missing). */
  notes: Record<string, NoteResult>;
  /** Every reading, proposal, approval, refusal and blocked attempt. Newest last. */
  journal: AuditEntry[];
  /** Jobs whose cancellation was approved. */
  removedJobs: string[];
  /** proposal id -> decision taken */
  decided: Record<string, Decision>;
};

const KEY = "lefil:session:v1";
const EMPTY: SessionState = { events: {}, proposals: {}, notes: {}, journal: [], removedJobs: [], decided: {} };

let state: SessionState = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();
let channel: BroadcastChannel | null = null;

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) state = { ...EMPTY, ...(JSON.parse(raw) as SessionState) };
  } catch { state = EMPTY; }
  try {
    channel = new BroadcastChannel("lefil");
    channel.onmessage = (e: MessageEvent<SessionState>) => { state = { ...EMPTY, ...e.data }; emit(); };
  } catch { channel = null; }
  window.addEventListener("storage", (e) => {
    if (e.key === "lefil:brain:updated") window.dispatchEvent(new Event("lefil-brain"));
    if (e.key !== KEY) return;
    try { state = e.newValue ? { ...EMPTY, ...(JSON.parse(e.newValue) as SessionState) } : EMPTY; } catch { state = EMPTY; }
    emit();
  });
}
function emit() { for (const l of listeners) l(); }
function set(next: SessionState) {
  state = next;
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* private mode: memory only */ }
  try { channel?.postMessage(next); } catch { /* ignore */ }
  emit();
}
function subscribe(l: () => void) { load(); listeners.add(l); return () => listeners.delete(l); }
function snapshot() { load(); return state; }
const serverSnapshot = () => EMPTY;

const nowIso = () => new Date().toISOString();
const rid = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const normalise = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** True when this exact note was already recorded on the thread. */
export function isDuplicateNote(threadId: string, text: string): boolean {
  const n = normalise(text);
  return !!n && (snapshot().events[threadId] ?? []).some((e) => e.kind === "note" && normalise(e.detail ?? "") === n);
}

export function addNote(threadId: string, result: NoteResult, actor = "Technicien"): { duplicate: boolean } {
  const s = snapshot();
  const at = nowIso();
  if (result.transcript && isDuplicateNote(threadId, result.transcript)) {
    set({ ...s, journal: [...s.journal, { id: rid("A"), at, threadId, actor, action: "duplicate_blocked", summary: "Même note envoyée deux fois : la deuxième est ignorée.", ruleId: "R-DOUBLON" }] });
    return { duplicate: true };
  }
  const reader = result.readBy === "ai" ? `l'IA (${result.model ?? "modèle"})` : "les règles (IA indisponible)";
  const event: ThreadEvent = { id: rid("note"), at, kind: "note", title: "Note du technicien", detail: result.transcript, actor };
  const have = new Set((s.proposals[threadId] ?? []).map((p) => p.id));
  const fresh = result.proposals.filter((p) => !have.has(p.id));
  const journal: AuditEntry[] = [
    ...s.journal,
    { id: rid("A"), at, threadId, actor, action: "read", summary: `Note lue par ${reader} en ${(result.ms / 1000).toFixed(1).replace(".", ",")} s.`, ...(result.model ? { model: result.model } : {}) },
    ...fresh.map((p): AuditEntry => ({ id: rid("A"), at, threadId, actor: "Règles", action: "proposed", summary: p.title, ruleId: p.rule.id, proposalId: p.id })),
  ];
  set({
    ...s,
    events: { ...s.events, [threadId]: [...(s.events[threadId] ?? []), event] },
    proposals: { ...s.proposals, [threadId]: [...(s.proposals[threadId] ?? []), ...fresh] },
    notes: { ...s.notes, [threadId]: result },
    journal,
  });
  return { duplicate: false };
}

type Destination = {room?: string; invoice?: string};
export async function decide(proposal: Proposal, decision: Decision, actor: string, destination?: Destination): Promise<AuditEntry & { document?: ApprovedDocument; invoice?: string }> {
  const s = snapshot();
  let entry: AuditEntry;
  let document: ApprovedDocument | undefined;
  let invoice: string | undefined;
  try {
    const res = await fetch("/api/decide", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ proposal, decision, actor, ...destination, seen: Object.keys(s.decided) }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body?.error ?? "Décision impossible pour le moment.");
    const { document: released, invoice: attachment, ...audit } = body;
    invoice = attachment;
    entry = audit as AuditEntry;
    document = released;
  } catch (e) {
    throw e instanceof Error ? e : new Error("Décision impossible pour le moment.");
  }
  const cur = snapshot();
  const next: SessionState = { ...cur, journal: [...cur.journal, entry] };
  if (entry.action === "approved" || entry.action === "rejected") {
    next.decided = { ...cur.decided, [proposal.id]: decision };
    const ev: ThreadEvent = {
      id: rid("decision"), at: entry.at, kind: "decision", actor,
      title: `${decision === "approve" ? "Approuvé" : "Refusé"} : ${proposal.title}`,
      ...(proposal.amountHt !== undefined ? { amountHt: proposal.amountHt } : {}),
      ...(proposal.message && decision === "approve" ? { detail: `Message prêt (rien n'est envoyé) : ${proposal.message}` } : {}),
    };
    next.events = { ...cur.events, [proposal.threadId]: [...(cur.events[proposal.threadId] ?? []), ev] };
    if (decision === "approve" && proposal.kind === "cancel_visit" && !cur.removedJobs.includes(proposal.threadId)) {
      next.removedJobs = [...cur.removedJobs, proposal.threadId];
    }
  }
  set(next);
  return { ...entry, document, invoice };
}

function notifyBrain() {
  window.dispatchEvent(new Event("lefil-brain"));
  try { localStorage.setItem("lefil:brain:updated",rid("B")); } catch { /* local tab only */ }
}

export function recordAutonomy(entries:AuditEntry[]) {
  const s=snapshot();
  const decided={...s.decided};
  for(const e of entries) if(e.action==="approved" && e.proposalId) decided[e.proposalId]="approve";
  set({...s,decided,journal:[...s.journal,...entries]});
}

export function recordBrain(entry:AuditEntry) {
  const s=snapshot();
  set({...s,journal:[...s.journal,entry]});
  if(entry.action==="approved") notifyBrain();
}

export async function reset() {
  const res=await fetch("/api/brain",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:"reset"})});
  if(!res.ok) throw new Error("Impossible de réinitialiser les règles.");
  set(EMPTY);
  notifyBrain();
}

export function useSession() {
  const s = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return {
    ...s,
    addNote: useCallback((threadId: string, result: NoteResult, actor?: string) => addNote(threadId, result, actor), []),
    decide: useCallback((p: Proposal, d: Decision, actor: string, destination?: Destination) => decide(p, d, actor, destination), []),
    isDuplicateNote: useCallback((threadId: string, text: string) => isDuplicateNote(threadId, text), []),
    reset: useCallback(() => reset(), []),
  };
}

/** Export the journal as CSV (for /journal). */
export function journalCsv(journal: AuditEntry[]): string {
  const cols: (keyof AuditEntry)[] = ["at", "threadId", "actor", "action", "summary", "ruleId", "proposalId", "model"];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [cols.join(";"), ...journal.map((e) => cols.map((c) => esc(e[c])).join(";"))].join("\n");
}
