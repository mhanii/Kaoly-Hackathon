import { getRoom, since, subscribe } from "@/lib/channel/rooms";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ room: string }> };

/** Server-sent events. Reconnect with Last-Event-ID (or ?after=) and the missed messages come first. */
export async function GET(req: Request, { params }: Ctx) {
  const { room } = await params;
  const r = getRoom(room);
  if (!r) return new Response(JSON.stringify({ error: "Cette conversation a expiré." }), { status: 404, headers: { "content-type": "application/json" } });
  const url = new URL(req.url);
  const after = Math.max(0, Number(req.headers.get("last-event-id") ?? url.searchParams.get("after") ?? 0) || 0);
  const enc = new TextEncoder();
  let off = () => {}, beat: ReturnType<typeof setInterval> | undefined, end: ReturnType<typeof setTimeout> | undefined;
  const stream = new ReadableStream({
    start(c) {
      const send = (chunk: string) => { try { c.enqueue(enc.encode(chunk)); } catch { /* closed */ } };
      const emit = (m: unknown & { seq: number }) => send(`id: ${m.seq}\nevent: message\ndata: ${JSON.stringify(m)}\n\n`);
      send("retry: 1500\n\n");
      for (const m of since(r, after)) emit(m);
      off = subscribe(r, emit);
      beat = setInterval(() => send(`: ping ${Date.now()}\n\n`), 15_000);
      end = setTimeout(() => { send("event: expired\ndata: {}\n\n"); try { c.close(); } catch { /* */ } }, Math.max(1000, r.expiresAt - Date.now()));
    },
    cancel() { off(); if (beat) clearInterval(beat); if (end) clearTimeout(end); },
  });
  req.signal.addEventListener("abort", () => { off(); if (beat) clearInterval(beat); if (end) clearTimeout(end); });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store, no-transform", connection: "keep-alive", "x-accel-buffering": "no" } });
}
