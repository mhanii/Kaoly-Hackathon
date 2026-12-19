// Signatures and stable ids. Server only (node:crypto). Unit tested.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { Proposal } from "./types";

const g = globalThis as unknown as { __lefilSecret?: string };
export function signingReady() {
  return process.env.NODE_ENV !== "production" || (process.env.SIGNING_SECRET?.trim().length ?? 0) >= 16;
}

function secret(): string {
  if (!signingReady()) throw new Error("Signature indisponible.");
  const env = process.env.SIGNING_SECRET;
  if (env && env.length >= 16) return env;
  // No secret configured: one random key per server process. Never shipped to the browser.
  g.__lefilSecret ??= randomBytes(32).toString("hex");
  return g.__lefilSecret;
}

/** JSON with sorted keys, so the same object always gives the same text. */
export function canonical(v: unknown): string {
  if (v === undefined) return "null";
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
}

export const sha = (s: string, n = 16) => createHash("sha256").update(s).digest("hex").slice(0, n);

export function proposalId(threadId: string, kind: string, basis: unknown): string {
  return `P-${sha(`${threadId}|${kind}|${canonical(basis)}`)}`;
}

export function signProposal(p: Omit<Proposal, "signature">): Proposal {
  return { ...p, signature: createHmac("sha256", secret()).update(canonical(p)).digest("hex") };
}

export function verifyProposal(p: Proposal): boolean {
  if (!p || typeof p.signature !== "string" || !/^[a-f0-9]{64}$/.test(p.signature) || !signingReady()) return false;
  const { signature, ...rest } = p;
  const want = createHmac("sha256", secret()).update(canonical(rest)).digest();
  let got: Buffer;
  try { got = Buffer.from(signature, "hex"); } catch { return false; }
  return got.length === want.length && timingSafeEqual(got, want);
}

/** Separate domain from proposal signatures. Policy cookies contain settings only. */
export function sealPolicy(value: unknown): string {
  const payload = Buffer.from(canonical(value)).toString("base64url");
  const mac = createHmac("sha256",secret()).update("lefil-policy-v1:" + payload).digest("base64url");
  return payload + "." + mac;
}

export function openPolicy(token: string): unknown {
  if (!signingReady() || token.length>4096) return null;
  const [payload,mac,extra] = token.split(".");
  if (!payload || !mac || extra!==undefined) return null;
  const expected=createHmac("sha256",secret()).update("lefil-policy-v1:" + payload).digest("base64url");
  const got=Buffer.from(mac);
  if (got.length!==expected.length || !timingSafeEqual(got,Buffer.from(expected))) return null;
  try { return JSON.parse(Buffer.from(payload,"base64url").toString("utf8")); }
  catch { return null; }
}
