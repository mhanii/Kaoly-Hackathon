export type PendingNote = {
  id: string;
  threadId: string;
  clientName: string;
  createdAt: string;
  text?: string;
  audio?: { base64: string; mime: string; durationSec: number };
  attempts: number;
  lastError?: string;
};

const OUTBOX_KEY = "lefil.phone.outbox.v1";
const EMPTY_OUTBOX: PendingNote[] = [];

let cachedRaw: string | null = null;
let cachedItems: PendingNote[] = EMPTY_OUTBOX;
const outboxListeners = new Set<() => void>();

export function getOutboxSnapshot(): PendingNote[] {
  if (typeof window === "undefined") return EMPTY_OUTBOX;
  try {
    const raw = window.localStorage.getItem(OUTBOX_KEY);
    if (raw === cachedRaw) return cachedItems;
    cachedRaw = raw;
    if (!raw) {
      cachedItems = EMPTY_OUTBOX;
      return cachedItems;
    }
    const parsed = JSON.parse(raw);
    cachedItems = Array.isArray(parsed) ? parsed : EMPTY_OUTBOX;
    return cachedItems;
  } catch {
    return EMPTY_OUTBOX;
  }
}

export function getServerOutboxSnapshot(): PendingNote[] {
  return EMPTY_OUTBOX;
}

export function subscribeOutbox(cb: () => void): () => void {
  outboxListeners.add(cb);
  const onStorage = (e: StorageEvent) => {
    if (e.key === OUTBOX_KEY) cb();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    outboxListeners.delete(cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function saveOutbox(items: PendingNote[]): { ok: boolean; error?: string } {
  if (typeof window === "undefined") return { ok: true };
  try {
    const raw = JSON.stringify(items);
    window.localStorage.setItem(OUTBOX_KEY, raw);
    cachedRaw = raw;
    cachedItems = items;
    outboxListeners.forEach((fn) => fn());
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        "Mémoire du téléphone pleine pour garder cet enregistrement audio. Essayez une note écrite plus courte.",
    };
  }
}

export function createOutboxId(): string {
  return `out_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
