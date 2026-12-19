"use client";

import type { ApiError, NoteResult } from "@/lib/types";
export { useSession } from "@/lib/store";

export type SendNotePayload = {
  threadId: string;
  text?: string;
  audio?: { base64: string; mime: string };
};

export type SendNoteResponse =
  | { ok: true; result: NoteResult }
  | { ok: false; kind: "offline" | "timeout" | "server"; message: string };

/**
 * Calls POST /api/note with a real 16 s AbortController timeout
 * (engine AI timeout is 12 s before falling back to local rules).
 * If offline or the network drops, returns kind:"offline" so the phone queues the note locally.
 */
export async function submitNoteToApi(
  payload: SendNotePayload,
  opts: { simulateOffline?: boolean; timeoutMs?: number } = {},
): Promise<SendNoteResponse> {
  if (
    opts.simulateOffline ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  ) {
    return {
      ok: false,
      kind: "offline",
      message:
        "Pas de connexion réseau. Votre note est gardée sur le téléphone et partira dès le retour du signal.",
    };
  }

  const controller = new AbortController();
  const timeoutMs = opts.timeoutMs ?? 16000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch("/api/note", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const data = (await res.json().catch(() => null)) as
      | NoteResult
      | ApiError
      | null;

    if (!res.ok) {
      const msg =
        data && "error" in data && typeof data.error === "string"
          ? data.error
          : "Impossible de lire la note pour le moment. Réessayez dans un instant.";
      return { ok: false, kind: "server", message: msg };
    }

    if (!data || !("facts" in data)) {
      return {
        ok: false,
        kind: "server",
        message: "Réponse inattendue du serveur. Réessayez.",
      };
    }

    return { ok: true, result: data };
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof DOMException && err.name === "AbortError") {
      return {
        ok: false,
        kind: "timeout",
        message:
          "La réponse met trop de temps (réseau lent). Votre note est gardée en attente pour être renvoyée.",
      };
    }
    return {
      ok: false,
      kind: "offline",
      message:
        "Connexion coupée pendant l'envoi. Votre note est gardée en sécurité sur le téléphone.",
    };
  }
}
