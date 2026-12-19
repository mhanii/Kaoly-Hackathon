"use client";
import { useCallback, useEffect, useRef, useState } from "react";

export type Msg = { seq: number; from: "customer" | "agent"; text: string; at: number; untrusted: boolean; proposalId?: string; invoice?: string };
export type Status = "connecting" | "live" | "reconnecting" | "expired";

/** Live messages of one room: SSE, with polling fallback and catch-up by sequence number after any drop. */
export function useRoom(room: string, onIncoming?: (m: Msg) => void) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [status, setStatus] = useState<Status>("connecting");
  const last = useRef(0);
  const cb = useRef(onIncoming);
  useEffect(() => { cb.current = onIncoming; }, [onIncoming]);
  const [active, setActive] = useState(room);
  if (active !== room) {
    setActive(room);
    setMessages([]);
    setStatus("connecting");
  }

  const take = useCallback((incoming: Msg[]) => {
    const fresh = incoming.filter((m) => m.seq > last.current).sort((a, b) => a.seq - b.seq);
    if (!fresh.length) return;
    last.current = fresh[fresh.length - 1]!.seq;
    setMessages((cur) => [...cur, ...fresh]);
    for (const m of fresh) cb.current?.(m);
  }, []);

  useEffect(() => {
    if (!room) return;
    last.current = 0;
    let es: EventSource | null = null, poll: ReturnType<typeof setInterval> | null = null, dead = false;
    const catchUp = async () => {
      try {
        const r = await fetch(`/api/channel/rooms/${room}/messages?after=${last.current}`, { cache: "no-store" });
        if (dead) return;
        if (r.status === 404) { setStatus("expired"); dead = true; es?.close(); return; }
        const j = await r.json() as { messages: Msg[] };
        if (!dead) take(j.messages);
        if (!dead && (!es || es.readyState === 2)) setStatus("reconnecting");
      } catch { setStatus((s) => (s === "expired" ? s : "reconnecting")); }
    };
    const open = () => {
      es = new EventSource(`/api/channel/rooms/${room}/events?after=${last.current}`);
      es.onopen = () => { setStatus("live"); void catchUp(); };
      es.addEventListener("message", (e) => { try { take([JSON.parse((e as MessageEvent).data) as Msg]); setStatus("live"); } catch { /* ignore */ } });
      es.addEventListener("expired", () => { dead = true; setStatus("expired"); es?.close(); });
      es.onerror = () => {
        if (dead) return;
        setStatus("reconnecting");
        if (es?.readyState === 2) setTimeout(() => { if (!dead) open(); }, 1500); // browser gave up: reopen ourselves
      };
    };
    open();
    poll = setInterval(() => { if (!dead) void catchUp(); }, 4000); // safety net: bad proxies, sleeping tabs
    const onVis = () => { if (document.visibilityState === "visible") void catchUp(); };
    document.addEventListener("visibilitychange", onVis);
    const onOff = () => setStatus((x) => (x === "expired" ? x : "reconnecting"));
    window.addEventListener("online", onVis);
    window.addEventListener("offline", onOff);
    return () => { dead = true; es?.close(); if (poll) clearInterval(poll); document.removeEventListener("visibilitychange", onVis); window.removeEventListener("online", onVis); window.removeEventListener("offline", onOff); };
  }, [room, take]);

  const send = useCallback(async (text: string): Promise<{ ok: boolean; error?: string }> => {
    try {
      const r = await fetch(`/api/channel/rooms/${room}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) });
      const j = await r.json() as { message?: Msg; error?: string };
      if (!r.ok) return { ok: false, error: j.error ?? "Envoi impossible." };
      if (j.message) take([j.message]);
      return { ok: true };
    } catch { return { ok: false, error: "Pas de réseau. Votre message n'est pas parti, réessayez." }; }
  }, [room, take]);

  return { messages, status, send };
}
