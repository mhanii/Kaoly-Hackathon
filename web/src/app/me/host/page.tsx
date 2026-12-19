"use client";
import { useState } from "react";
import { QrCode } from "@/components/channel/QrCode";
import { useHostRoom } from "@/lib/channel/useHostRoom";
import { contactHash, mailtoLink, waLink } from "@/lib/channel/links";

// Minimal working host screen (product restyles it): QR, live messages, and the no-key "open in WhatsApp / email" links.
export default function Host() {
  const { room, error, messages, status } = useHostRoom();
  const [approved, setApproved] = useState("Bonjour, nous corrigeons votre facture. Cordialement.");
  const [to, setTo] = useState("");
  const [msg, setMsg] = useState("");
  const open = async (kind: "wa" | "mail") => {
    setMsg("");
    const h = contactHash(to);
    if (!h) return setMsg("Numéro ou adresse invalide.");
    const r = await fetch("/api/channel/check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ hash: h }) });
    const j = await r.json();
    if (j.blocked) return setMsg(j.reason ?? "Contact bloqué.");
    const link = kind === "wa" ? waLink(to, approved) : mailtoLink(to, "Votre facture", approved);
    if (!link) return setMsg("Numéro ou adresse invalide.");
    window.open(link, "_blank", "noopener,noreferrer");
  };
  return (
    <main style={{ padding: 24, fontFamily: "system-ui", maxWidth: 900, margin: "0 auto" }}>
      <h1>Vous êtes le client</h1>
      {error && <p role="alert">{error}</p>}
      {room && (<><QrCode value={room.url} /><p data-testid="room-url">{room.url}</p><p data-testid="host-status">{status}</p></>)}
      <ul data-testid="feed">{messages.map((m) => <li key={m.seq}>{m.from === "customer" ? "Client" : "Service"} : {m.text}</li>)}</ul>
      <h2>Après approbation : ouvrir dans…</h2>
      <textarea value={approved} onChange={(e) => setApproved(e.target.value)} rows={3} style={{ width: "100%" }} />
      <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Numéro ou e-mail, tapé ici, jamais envoyé à notre serveur" style={{ width: "100%" }} />
      <button onClick={() => open("wa")}>Ouvrir dans WhatsApp</button> <button onClick={() => open("mail")}>Ouvrir dans l'e-mail</button>
      {msg && <p role="alert">{msg}</p>}
    </main>
  );
}
