import { signingReady } from "@/lib/sign";
import { NextResponse } from "next/server";
import type { ZodError } from "zod";

export const fail = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });
export const ok = <T>(body: T) => NextResponse.json(body, { headers: { "cache-control": "no-store" } });
export function zodMessage(e: ZodError): string {
  const i = e.issues[0];
  return i ? `Requête invalide (${i.path.join(".") || "corps"}).` : "Requête invalide.";
}
export async function readJson(req: Request, maxBytes: number): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) throw new Error("too_big");
  if (!req.body) throw new Error("empty");
  let size = 0;
  let text = "";
  const decoder = new TextDecoder();
  const reader = req.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      void reader.cancel();
      throw new Error("too_big");
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  return JSON.parse(text);
}

// Local demo server, one fixed window per endpoint and process.
export function guard(limit: number) {
  let until = 0;
  let count = 0;
  return () => {
    if (!signingReady()) return fail("Signature indisponible.", 503);
    const now = Date.now();
    if (now >= until) {
      until = now + 60_000;
      count = 0;
    }
    if (++count > limit) return fail("Trop de requêtes. Réessayez dans une minute.", 429);
  };
}
