"use client";
import { useCallback, useEffect, useState } from "react";
import type { Proposal } from "@/lib/types";
import { useRoom, type Msg } from "./useRoom";

/** Big-screen side. `create()` makes a room; `messages` are the customer's (untrusted) and the approved replies.
 *  Mask `m.text` with the privacy gateway before any model sees it. `reply()` only accepts a signed, human-approved customer_message proposal. */
export function useHostRoom(onCustomerMessage?: (m: Msg) => void, enabled = true) {
  const [room, setRoom] = useState<{ room: string; hostKey: string; url: string; expiresAt: number } | null>(null);
  const [error, setError] = useState("");
  const create = useCallback(async () => {
    setError("");
    try {
      const r = await fetch("/api/channel/rooms", { method: "POST" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setRoom(j);
    } catch (e) { setError(e instanceof Error ? e.message : "Création impossible."); }
  }, []);
  useEffect(() => {
    if (!enabled) return;
    const request = window.setTimeout(() => void create(), 0);
    return () => window.clearTimeout(request);
  }, [create, enabled]);
  const live = useRoom(room?.room ?? "", (m) => { if (room && m.from === "customer") onCustomerMessage?.(m); });
  const reply = useCallback(async (proposal: Proposal, actor: string) => {
    if (!room) return { ok: false, error: "Pas de conversation." };
    const r = await fetch(`/api/channel/rooms/${room.room}/reply`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hostKey: room.hostKey, proposal, actor }) });
    const j = await r.json();
    return r.ok ? { ok: true as const } : { ok: false as const, error: (j.error as string) ?? "Envoi impossible." };
  }, [room]);
  return { room, error, create, messages: room ? live.messages : [], status: room ? live.status : "connecting", reply };
}
