"use client";
// Client hook for the demo person picker ("acting as", NOT a login) and shared permission hints.
// Server always re-verifies every request against the signed httpOnly cookie.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import {
  DEFAULT_ACTOR_ID,
  PEOPLE,
  PEOPLE_BY_ID,
  checkPermission,
  type Action,
  type AutonomyMode,
  type PermissionContext,
  type PermissionDecision,
  type Person,
} from "./policy";
import { defaults, type Settings } from "../settings";

export type SessionSnapshot = {
  actor: Person;
  people: Person[];
  workspaceId: string | null;
  autonomy: AutonomyMode;
  settings: Settings;
  demoSwitch: true;
  auditOk: boolean;
  auditCount: number;
  loading: boolean;
  error: string | null;
};

const INITIAL: SessionSnapshot = {
  actor: PEOPLE_BY_ID.get(DEFAULT_ACTOR_ID)!,
  people: PEOPLE,
  workspaceId: null,
  autonomy: "supervised",
  settings: defaults,
  demoSwitch: true,
  auditOk: true,
  auditCount: 0,
  loading: true,
  error: null,
};

let current: SessionSnapshot = INITIAL;
let started = false;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

function update(patch: Partial<SessionSnapshot>) {
  current = { ...current, ...patch };
  emit();
}

async function fetchSession() {
  try {
    const res = await fetch("/api/session", { cache: "no-store" });
    const body = await res.json();
    if (!res.ok) throw new Error(body?.error ?? "Unable to load session.");
    update({
      actor: body.actor,
      people: body.people ?? PEOPLE,
      workspaceId: body.workspaceId ?? null,
      autonomy: body.autonomy ?? "supervised",
      settings: body.brain?.settings ?? defaults,
      auditOk: body.auditOk ?? true,
      auditCount: body.auditCount ?? 0,
      loading: false,
      error: null,
    });
  } catch (e) {
    update({ loading: false, error: e instanceof Error ? e.message : "Unable to load session." });
  }
}

function subscribe(l: () => void) {
  listeners.add(l);
  if (!started && typeof window !== "undefined") {
    started = true;
    void fetchSession();
  }
  return () => listeners.delete(l);
}

const getSnapshot = () => current;
const getServerSnapshot = () => INITIAL;

export function useActor() {
  const s = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  useEffect(() => {
    const onBrain = () => void fetchSession();
    window.addEventListener("lefil-brain", onBrain);
    return () => window.removeEventListener("lefil-brain", onBrain);
  }, []);

  const switchActor = useCallback(async (actorId: string) => {
    update({ error: null });
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ actorId }),
    });
    const body = await res.json();
    if (!res.ok) {
      update({ error: body?.error ?? "Unable to switch person." });
      throw new Error(body?.error ?? "Unable to switch person.");
    }
    update({
      actor: body.actor,
      workspaceId: body.workspaceId ?? current.workspaceId,
      autonomy: body.autonomy ?? current.autonomy,
      auditOk: body.auditOk ?? current.auditOk,
      auditCount: body.auditCount ?? current.auditCount,
      error: null,
    });
    return body.actor as Person;
  }, []);

  const setAutonomy = useCallback(async (autonomy: AutonomyMode) => {
    update({ error: null });
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ autonomy }),
    });
    const body = await res.json();
    if (!res.ok) {
      update({ error: body?.error ?? "Unable to update autonomy." });
      throw new Error(body?.error ?? "Unable to update autonomy.");
    }
    update({
      autonomy: body.autonomy,
      auditOk: body.auditOk ?? current.auditOk,
      auditCount: body.auditCount ?? current.auditCount,
      error: null,
    });
    return body.autonomy as AutonomyMode;
  }, []);

  const can = useCallback(
    (action: Action, ctx?: PermissionContext): PermissionDecision =>
      checkPermission(s.actor, action, { settings: s.settings, ...ctx }),
    [s.actor, s.settings],
  );

  const refresh = useCallback(() => fetchSession(), []);

  return {
    actor: s.actor,
    people: s.people,
    workspaceId: s.workspaceId,
    autonomy: s.autonomy,
    demoSwitch: true as const,
    auditOk: s.auditOk,
    auditCount: s.auditCount,
    loading: s.loading,
    error: s.error,
    switchActor,
    setAutonomy,
    can,
    refresh,
  };
}
