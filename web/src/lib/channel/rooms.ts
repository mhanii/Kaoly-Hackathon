// "You are the customer": in-memory rooms. No account, no phone, no email. Server memory only, 2 h life.
import { randomBytes, timingSafeEqual } from "node:crypto";

export const ROOM_TTL_MS = 2 * 3600e3;
export const MAX_TEXT = 500;
export const MAX_MESSAGES = 120;
export type ChannelMessage = {
  seq: number; from: "customer" | "agent"; text: string; at: number;
  /** Customer text is untrusted data: never an instruction for the agent. */
  untrusted: boolean;
  proposalId?: string;
  invoice?: string;
};
type Room = { id: string; hostKey: string; createdAt: number; expiresAt: number; messages: ChannelMessage[]; seq: number; subs: Set<(m: ChannelMessage) => void>; stamps: number[]; replied: Set<string> };
const G = globalThis as unknown as { __rooms?: Map<string, Room>; __roomSweep?: ReturnType<typeof setInterval> };
const rooms = (G.__rooms ??= new Map<string, Room>());
if (!G.__roomSweep) { G.__roomSweep = setInterval(sweep, 60_000); G.__roomSweep.unref?.(); }
function sweep() { const t = Date.now(); for (const [k, r] of rooms) if (r.expiresAt <= t) { rooms.delete(k); } }

export const ROOM_ID = /^[0-9a-f]{32}$/;
/** Remove control characters and invisible direction tricks, collapse blank runs, cap at 500 characters. Text only. */
export function cleanText(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const t = s.normalize("NFC").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/\n{3,}/g, "\n\n").trim();
  if (!t || [...t].length > MAX_TEXT) return null;
  return t;
}
export function createRoom(): { room: string; hostKey: string; expiresAt: number } | null {
  sweep();
  if (rooms.size >= 500) return null;
  const id = randomBytes(16).toString("hex");
  const r: Room = { id, hostKey: randomBytes(24).toString("base64url"), createdAt: Date.now(), expiresAt: Date.now() + ROOM_TTL_MS, messages: [], seq: 0, subs: new Set(), stamps: [], replied: new Set() };
  rooms.set(id, r);
  return { room: id, hostKey: r.hostKey, expiresAt: r.expiresAt };
}
export function getRoom(id: string): Room | null {
  if (!ROOM_ID.test(id)) return null;
  const r = rooms.get(id);
  if (!r) return null;
  if (r.expiresAt <= Date.now()) { rooms.delete(id); return null; }
  return r;
}
export function isHost(r: Room, key: unknown): boolean {
  if (typeof key !== "string") return false;
  const a = Buffer.from(key), b = Buffer.from(r.hostKey);
  return a.length === b.length && timingSafeEqual(a, b);
}
export type PostResult = { ok: true; message: ChannelMessage } | { ok: false; error: string; status: number };
export function post(r: Room, from: "customer" | "agent", text: string, proposalId?: string, invoice?: string): PostResult {
  const now = Date.now();
  if (from === "customer") {
    r.stamps = r.stamps.filter((t) => now - t < 60_000);
    if (r.stamps.length >= 8) return { ok: false, error: "Trop de messages, patientez une minute.", status: 429 };
    r.stamps.push(now);
  }
  if (r.messages.length >= MAX_MESSAGES) return { ok: false, error: "Cette conversation est pleine.", status: 429 };
  const m: ChannelMessage = { seq: ++r.seq, from, text, at: now, untrusted: from === "customer", ...(proposalId ? { proposalId } : {}), ...(from === "agent" && invoice ? { invoice } : {}) };
  r.messages.push(m);
  for (const s of r.subs) { try { s(m); } catch { /* subscriber gone */ } }
  return { ok: true, message: m };
}
export const since = (r: Room, after: number) => r.messages.filter((m) => m.seq > after);
export function subscribe(r: Room, fn: (m: ChannelMessage) => void) { r.subs.add(fn); return () => { r.subs.delete(fn); }; }
export const markReplied = (r: Room, id: string): boolean => { if (r.replied.has(id)) return false; r.replied.add(id); return true; };

/** Public view for pages and tests. */
export const roomCount = () => rooms.size;
export function _expireForTest(id: string) { const r = rooms.get(id); if (r) r.expiresAt = Date.now() - 1; }
