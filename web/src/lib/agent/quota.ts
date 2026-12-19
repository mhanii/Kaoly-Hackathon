// Site-wide quota and concurrency guard for POST /api/investigate.
// Protects live model credit with env-configurable limits (200/day, 6 concurrent, 10/visitor/10m).

const g = globalThis as unknown as {
  __investigateQuota?: {
    dayKey: string;
    dailyCount: number;
    active: number;
    visitors: Map<string, number[]>;
  };
};

function state() {
  const today = new Date().toISOString().slice(0, 10);
  if (!g.__investigateQuota || g.__investigateQuota.dayKey !== today) {
    g.__investigateQuota = {
      dayKey: today,
      dailyCount: 0,
      active: 0,
      visitors: new Map(),
    };
  }
  return g.__investigateQuota;
}

function numEnv(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

export function getQuotaConfig() {
  return {
    dailyCap: numEnv("INVESTIGATE_DAILY_CAP", 200),
    maxConcurrent: numEnv("INVESTIGATE_MAX_CONCURRENT", 6),
    visitorLimit: numEnv("INVESTIGATE_VISITOR_LIMIT", 10),
    visitorWindowMs: numEnv("INVESTIGATE_VISITOR_WINDOW_MS", 10 * 60_000),
  };
}

export type QuotaDecision =
  | { ok: true; release: () => void; remainingDaily: number }
  | { ok: false; status: 429; error: string };

export function acquireInvestigationSlot(visitorKey: string): QuotaDecision {
  const cfg = getQuotaConfig();
  const s = state();
  const now = Date.now();

  if (s.dailyCount >= cfg.dailyCap) {
    return {
      ok: false,
      status: 429,
      error: `Daily investigation cap reached (${cfg.dailyCap}/day). Try again tomorrow or replay a recorded run.`,
    };
  }
  if (s.active >= cfg.maxConcurrent) {
    return {
      ok: false,
      status: 429,
      error: `Too many active investigations right now (${cfg.maxConcurrent} max concurrent). Retry in a few seconds.`,
    };
  }

  const hits = (s.visitors.get(visitorKey) ?? []).filter((t) => now - t < cfg.visitorWindowMs);
  if (hits.length >= cfg.visitorLimit) {
    return {
      ok: false,
      status: 429,
      error: `Visitor limit reached (${cfg.visitorLimit} investigations per 10 minutes). Please wait a few minutes.`,
    };
  }

  hits.push(now);
  s.visitors.set(visitorKey, hits);
  if (s.visitors.size > 2000) {
    for (const [k, v] of s.visitors) {
      if (!v.some((t) => now - t < cfg.visitorWindowMs)) s.visitors.delete(k);
    }
  }
  s.dailyCount++;
  s.active++;

  let released = false;
  return {
    ok: true,
    remainingDaily: Math.max(0, cfg.dailyCap - s.dailyCount),
    release: () => {
      if (released) return;
      released = true;
      s.active = Math.max(0, s.active - 1);
    },
  };
}

export function resetQuotaForTest(): void {
  g.__investigateQuota = undefined;
}
