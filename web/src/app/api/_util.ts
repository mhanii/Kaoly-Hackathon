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
  const text = await req.text();
  if (text.length > maxBytes) throw new Error("too_big");
  return JSON.parse(text);
}
