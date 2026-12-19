// Server-side engine: plan, threads, note reading, decisions. Import from server components and route handlers only.
import planData from "@/brevane/plan.json";
import threadsData from "@/brevane/threads.json";
import catalogueData from "@/brevane/catalogue.json";
import type { AuditEntry, Evidence, NoteResult, PlanJob, Proposal, Thread, ThreadEvent } from "./types";
import { type CataloguePart, type ProposalDraft, type ThreadCtx, checkFacts, proposalsFromChecks, proposalsFromFacts, RULES } from "./rules";
import { readNoteText, type ReadInput } from "./reader";
import { proposalId, sha, signProposal, verifyProposal, canonical } from "./sign";

type Plan = { jobs: PlanJob[]; summary: { total: number; flagged: number; byKind: Record<string, number> } };
import { eventEnglish, jobEnglish, part, term } from "./source-english";
const sourcePlan = planData as unknown as Plan;
const PLAN = {...sourcePlan,jobs:sourcePlan.jobs.map(jobEnglish)};
const sourceThreads = threadsData as unknown as Record<string, { events: ThreadEvent[]; ctx: ThreadCtx }>;
const THREADS = Object.fromEntries(Object.entries(sourceThreads).map(([id, {events,ctx}])=>[id,{events:events.map(eventEnglish),ctx:{...ctx,contract:ctx.contract && {...ctx.contract,status:term(ctx.contract.status)},equipment:ctx.equipment && {...ctx.equipment,type:term(ctx.equipment.type)}}}]));
export const CATALOGUE = (catalogueData as unknown as CataloguePart[]).map(p=>({...p,label:part(p.label)}));
const JOBS = new Map(PLAN.jobs.map((j) => [j.id, j]));

/** Problems first (blocking, then warnings), then by day and slot. */
export function getPlan(): Plan {
  const rank = (j: PlanJob) => (j.checks.some((c) => c.severity === "block") ? 0 : j.checks.length ? 1 : 2);
  const jobs = [...PLAN.jobs].sort((a, b) => rank(a) - rank(b) || a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot) || a.id.localeCompare(b.id));
  return { jobs, summary: PLAN.summary };
}

export function getJob(id: string): PlanJob | null {
  return JOBS.get(id) ?? null;
}

export function getThread(id: string): Thread | null {
  const job = JOBS.get(id);
  const t = THREADS[id];
  if (!job || !t) return null;
  return { id, job, events: t.events };
}

export function getThreadContext(id: string): ThreadCtx | null {
  return THREADS[id]?.ctx ?? null;
}

function finish(threadId: string, d: ProposalDraft, basis: unknown): Proposal {
  return signProposal({ id: proposalId(threadId, d.kind, basis), threadId, ...d });
}

/** Proposals that come from the plan checks (before any note). Signed, stable ids. */
export function getProposals(id: string): Proposal[] {
  const job = JOBS.get(id);
  if (!job) return [];
  return proposalsFromChecks(job).map((d) => finish(id, d, { checks: job.checks.map((c) => c.kind), title: d.title }));
}

export class EngineError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

export async function readNote(input: { threadId: string } & ReadInput, settings=defaults): Promise<NoteResult> {
  const t0 = Date.now();
  const job = JOBS.get(input.threadId);
  const ctx = THREADS[input.threadId]?.ctx;
  if (!job || !ctx) throw new EngineError("Job not found.", 404);
  if (!input.text?.trim() && !input.audio) throw new EngineError("Record a note, type one or choose an example.");
  const r = await readNoteText(input, job, CATALOGUE);
  const facts = checkFacts(r.facts, CATALOGUE);
  const noteHash = sha(`${input.threadId}|${normaliseNote(r.transcript)}`, 12);
  const ev: Evidence = { file: "Technician note", rowId: `note-${noteHash}`, date: new Date().toISOString().slice(0, 10), quote: r.transcript.slice(0, 240) };
  const proposals = proposalsFromFacts(job, ctx, facts, CATALOGUE, ev).map((d) => {
    if (d.kind==="draft_invoice" || d.kind==="block_invoice" && d.amountHt!==undefined) {
      const lyon=job.agency==="Vénissieux";
      d.owner=invoiceOwner(settings,d.amountHt??0,lyon && d.kind==="block_invoice",lyon?"Lyon":"Paris");
    }
    return finish(input.threadId,d,{facts,kind:d.kind,title:d.title});
  });
  return { transcript: r.transcript, readBy: r.readBy, ...(r.model ? { model: r.model } : {}), ms: Date.now() - t0, facts, proposals };
}

export function normaliseNote(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

// Short server memory against double clicks and replays racing each other. The browser's `seen` list is the main guard.
const g = globalThis as unknown as { __lefilDecided?: Map<string, number> };
const recent = (g.__lefilDecided ??= new Map());
const REPLAY_WINDOW_MS = 10_000;

export function decide(input: { proposal: Proposal; decision: "approve" | "reject"; actor: string; seen: string[]; skipGlobalReplay?: boolean }, settings=defaults): AuditEntry {
  const { proposal: p, decision, actor, seen, skipGlobalReplay } = input;
  const at = new Date().toISOString();
  const base = { at, threadId: String(p?.threadId ?? "unknown"), actor, proposalId: p?.id, ruleId: p?.rule?.id };
  const id = (action: string) => `A-${sha(`${p?.id}|${action}|${at}|${Math.random()}`, 12)}`;
  const isFreeText = p?.threadId === "FREE-TEXT" || String(p?.threadId ?? "").startsWith("PHONE-");
  if (!verifyProposal(p) || (!JOBS.has(p.threadId) && !queueIds.has(p.threadId) && !CASE_IDS.has(p.threadId) && !isFreeText)) {
    return { id: id("invalid"), ...base, action: "invalid_blocked", summary: "Unknown or modified proposal. Nothing changed." };
  }
  const qExpected = queueIds.has(p.threadId) ? queueDraft(p.threadId, settings) : null;
  if (queueIds.has(p.threadId) && p.id === proposalId(p.threadId, p.kind, { rule: p.rule.id })) {
    if (!qExpected || p.signature !== finish(p.threadId, qExpected, { rule: qExpected.rule.id }).signature)
      return { id: id("stale"), ...base, action: "invalid_blocked", summary: "The rule changed. Refresh this case." };
  } else if (p.kind === "draft_invoice" || (p.kind === "block_invoice" && p.amountHt !== undefined)) {
    const agency = JOBS.get(p.threadId)?.agency ?? CASE_BY_ID.get(p.threadId)?.agency;
    if (agency) {
      const lyon = agency === "Vénissieux";
      if (invoiceOwner(settings, p.amountHt ?? 0, lyon && p.kind === "block_invoice", lyon ? "Lyon" : "Paris").name !== p.owner.name)
        return { id: id("stale"), ...base, action: "invalid_blocked", summary: "The reviewer changed. Read the note again." };
    }
  }
  if (!skipGlobalReplay) {
    const now = Date.now();
    for (const [k, t] of recent) if (now - t > REPLAY_WINDOW_MS) recent.delete(k);
  }
  if (seen.includes(p.id) || (!skipGlobalReplay && recent.has(p.id))) {
    return { id: id("dup"), ...base, action: "duplicate_blocked", summary: `Already reviewed: ${p.title}. Duplicate decision blocked.` };
  }
  if (!skipGlobalReplay) recent.set(p.id, Date.now());
  const approved = decision === "approve";
  return {
    id: id(decision), ...base, action: approved ? "approved" : "rejected",
    summary: `${approved ? "Approved" : "Rejected"} : ${p.title}${p.message && approved ? " (draft prepared)" : ""}`,
    inputHash: sha(canonical(p), 12),
  };
}

export { RULES };

import { groups, queueIds, queueDraft } from "./queue";
import { defaults, invoiceOwner } from "./settings";
import { CASE_BY_ID, CASE_IDS } from "./agent/data";
// Building and signing every case costs about a second of CPU, so keep the last few settings.
const queues = new Map<string, ReturnType<typeof buildQueue>>();
export function getQueue(settings=defaults) {
  const key = canonical(settings);
  const hit = queues.get(key);
  if (hit) return hit;
  const made = buildQueue(settings);
  if (queues.size >= 8) queues.delete(queues.keys().next().value!);
  queues.set(key, made);
  return made;
}

function buildQueue(settings=defaults) {
  const dispatch = getPlan().jobs.flatMap(job=>{
    if(!job.checks.some(c=>c.kind==="already_done")) return [];
    const proposal=getProposals(job.id).find(p=>p.kind==="cancel_visit")!;
    return [{id:job.id,groupId:"dispatch" as const,agent:"Dispatch guard",client:job.client.name,agency:job.agency,
      date:job.date,title:"Confirm before cancelling",detail:proposal.why,amount:null,proposal}];
  });
  dispatch.sort((a,b)=>Number(b.id==="PLAN-2026-0008")-Number(a.id==="PLAN-2026-0008"));
  return groups(dispatch,(id,d)=>finish(id,d,{rule:d.rule.id}),settings);
}
