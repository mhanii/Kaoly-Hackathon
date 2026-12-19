"use client";
import { useEffect, useRef, useState } from "react";
import { useRoom, type Msg } from "@/lib/channel/useRoom";

const PREFILL = "Encore une facture de déplacement alors qu'on a un contrat. Merci de corriger.";
const MAX = 500;
let ctx: AudioContext | null = null;
function ding() {
  try {
    ctx ??= new AudioContext();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 660; g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.4);
  } catch { /* sound not allowed */ }
}

export default function MeClient({ room }: { room: string }) {
  const [text, setText] = useState(PREFILL);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const { messages, status, send } = useRoom(room, (m: Msg) => {
    if (m.from === "agent") { try { navigator.vibrate?.([120, 60, 120]); } catch { /* */ } ding(); }
  });
  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages.length]);

  const submit = async () => {
    const t = text.trim();
    if (!t || [...t].length > MAX || busy) return;
    try { ctx ??= new AudioContext(); void ctx.resume(); } catch { /* */ }
    setBusy(true); setErr("");
    const r = await send(t);
    setBusy(false);
    if (r.ok) setText(""); else setErr(r.error ?? "Envoi impossible.");
  };
  const n = [...text].length;
  const label = { connecting: "Connexion…", live: "En direct", reconnecting: "Connexion perdue, nouvelle tentative…", expired: "Conversation terminée" }[status];

  return (
    <main style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", maxWidth: 520, margin: "0 auto", padding: "16px 16px 12px", fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ fontSize: 20, margin: "0 0 4px" }}>Vous êtes le client</h1>
      <p style={{ margin: "0 0 12px", color: "#555", fontSize: 14 }}>Écrivez au service comptabilité. Vous pouvez modifier le message. Aucun numéro ni e-mail demandé.</p>
      <div role="status" aria-live="polite" style={{ fontSize: 12, color: status === "live" ? "#176b3a" : status === "expired" ? "#a00" : "#8a5a00", marginBottom: 8 }}>● {label}</div>
      <section aria-label="Conversation" style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, paddingBottom: 8 }}>
        {messages.length === 0 && <p style={{ color: "#777", fontSize: 14 }}>Pas encore de message.</p>}
        {messages.map((m) => (
          <div key={m.seq} style={{ alignSelf: m.from === "customer" ? "flex-end" : "flex-start", maxWidth: "85%", background: m.from === "customer" ? "#ff6a1a" : "#eee", color: m.from === "customer" ? "#fff" : "#111", padding: "8px 12px", borderRadius: 14, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            <div style={{ fontSize: 11, opacity: 0.75 }}>{m.from === "customer" ? "Vous" : "Service client (validé par un humain)"}</div>
            {m.text}
            {m.from === "agent" && m.invoice && <a href={"/api/invoices/" + m.invoice} target="_blank" rel="noreferrer" style={{display:"block",fontWeight:600,paddingTop:12,textDecoration:"underline"}}>Ouvrir le projet de facture · PDF</a>}
          </div>
        ))}
        <div ref={end} />
      </section>
      {status !== "expired" && (
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }} style={{ position: "sticky", bottom: 0, background: "#fff", paddingTop: 8 }}>
          <label htmlFor="msg" style={{ position: "absolute", left: -9999 }}>Votre message</label>
          <textarea id="msg" value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={MAX * 2} style={{ width: "100%", boxSizing: "border-box", fontSize: 16, padding: 10, borderRadius: 10, border: "1px solid #ccc" }} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
            <span style={{ fontSize: 12, color: n > MAX ? "#a00" : "#777" }}>{n}/{MAX}</span>
            <button type="submit" disabled={busy || !text.trim() || n > MAX} style={{ fontSize: 16, padding: "12px 20px", borderRadius: 10, border: 0, background: "#ff6a1a", color: "#fff", minHeight: 44 }}>{busy ? "Envoi…" : "Envoyer"}</button>
          </div>
          {err && <p role="alert" style={{ color: "#a00", fontSize: 14, margin: "6px 0 0" }}>{err}</p>}
        </form>
      )}
    </main>
  );
}
