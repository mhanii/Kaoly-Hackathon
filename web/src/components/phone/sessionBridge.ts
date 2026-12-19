"use client";

import { useCallback, useSyncExternalStore } from "react";
import type {
  ApiError,
  AuditEntry,
  NoteResult,
  PlanJob,
  Proposal,
  ThreadEvent,
} from "@/lib/types";

/**
 * Shared browser session shape defined in BUILD_COMMON.md.
 * Replaced directly by `@/lib/store` as soon as `agent/engine` is merged.
 */
export type SessionState = {
  events: Record<string, ThreadEvent[]>;
  proposals: Record<string, Proposal[]>;
  journal: AuditEntry[];
  removedJobs: string[];
};

const STORAGE_KEY = "lefil-session-v1";
const CHANNEL_NAME = "lefil-session";

const EMPTY_STATE: SessionState = {
  events: {},
  proposals: {},
  journal: [],
  removedJobs: [],
};

let cachedRaw: string | null = null;
let cachedState: SessionState = EMPTY_STATE;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

function readState(): SessionState {
  if (typeof window === "undefined") return EMPTY_STATE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedState;
    cachedRaw = raw;
    if (!raw) {
      cachedState = EMPTY_STATE;
      return cachedState;
    }
    const parsed = JSON.parse(raw) as Partial<SessionState>;
    cachedState = {
      events: parsed.events ?? {},
      proposals: parsed.proposals ?? {},
      journal: Array.isArray(parsed.journal) ? parsed.journal : [],
      removedJobs: Array.isArray(parsed.removedJobs) ? parsed.removedJobs : [],
    };
    return cachedState;
  } catch {
    return EMPTY_STATE;
  }
}

function subscribeSession(cb: () => void) {
  listeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  let ch: BroadcastChannel | null = null;
  try {
    ch = new BroadcastChannel(CHANNEL_NAME);
    ch.onmessage = () => cb();
  } catch {
    ch = null;
  }
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", onStorage);
    ch?.close();
  };
}

function writeState(next: SessionState) {
  if (typeof window === "undefined") return;
  try {
    const raw = JSON.stringify(next);
    window.localStorage.setItem(STORAGE_KEY, raw);
    cachedRaw = raw;
    cachedState = next;
  } catch {
    // ignore quota errors
  }
  notifyListeners();
  try {
    const ch = new BroadcastChannel(CHANNEL_NAME);
    ch.postMessage({ type: "sync", at: Date.now() });
    ch.close();
  } catch {
    // BroadcastChannel unavailable
  }
}

export function usePhoneSession() {
  const state = useSyncExternalStore(
    subscribeSession,
    readState,
    () => EMPTY_STATE,
  );

  const addNote = useCallback((threadId: string, result: NoteResult) => {
    const cur = readState();
    const now = new Date().toISOString();
    const existingProps = cur.proposals[threadId] ?? [];
    const seenPropIds = new Set(existingProps.map((p) => p.id));

    const newProps = result.proposals.filter((p) => !seenPropIds.has(p.id));
    const mergedProps = [...existingProps, ...newProps];

    const ev: ThreadEvent = {
      id: `note_${Date.now().toString(36)}`,
      at: now,
      kind: "note",
      title:
        result.readBy === "ai"
          ? "Note vocale lue par l'IA"
          : "Note lue par les règles locales",
      detail: result.transcript,
      actor: "Technicien terrain",
    };

    const existingEvents = cur.events[threadId] ?? [];
    const audit: AuditEntry = {
      id: `aud_${Date.now().toString(36)}`,
      at: now,
      threadId,
      actor: "Technicien",
      action:
        result.proposals.length > 0 && newProps.length === 0
          ? "duplicate_blocked"
          : "read",
      summary:
        result.proposals.length > 0 && newProps.length === 0
          ? "Note déjà enregistrée — doublon évité"
          : `Note reçue (${result.readBy === "ai" ? "IA" : "règles"}, ${result.ms} ms) · ${result.proposals.length} suite(s)`,
      model: result.model,
    };

    const next: SessionState = {
      ...cur,
      events: {
        ...cur.events,
        [threadId]: [...existingEvents, ev],
      },
      proposals: {
        ...cur.proposals,
        [threadId]: mergedProps,
      },
      journal: [audit, ...cur.journal].slice(0, 120),
    };
    writeState(next);
    return {
      duplicateDetected:
        result.proposals.length > 0 && newProps.length === 0,
    };
  }, []);

  const reset = useCallback(() => {
    writeState(EMPTY_STATE);
  }, []);

  return {
    ...state,
    addNote,
    reset,
  };
}

export type SendNotePayload = {
  threadId: string;
  text?: string;
  audio?: { base64: string; mime: string };
};

export type SendNoteResponse =
  | { ok: true; result: NoteResult; previewOnly?: boolean }
  | { ok: false; kind: "offline" | "timeout" | "server"; message: string };

/**
 * Calls POST /api/note with a real 16 s AbortController timeout.
 * If network is offline or fails, returns kind:"offline" so the caller queues the note locally.
 */
export async function submitNoteToApi(
  payload: SendNotePayload,
  opts: { simulateOffline?: boolean; timeoutMs?: number; job?: PlanJob } = {},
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

    if (res.status === 404) {
      return {
        ok: false,
        kind: "server",
        message:
          "Le serveur d'analyse (/api/note) n'est pas encore démarré sur cette branche. Votre note reste enregistrée.",
      };
    }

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
