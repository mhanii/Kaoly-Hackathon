"use client";

import { useEffect, useRef, useState, useEffectEvent } from "react";
import {
  ArrowRight,
  ChevronDown,
  LockKeyhole,
  Square,
  Undo2,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui";
import {
  agents,
  cap,
  initialGrant,
  type Grant,
  type Control,
  type Preview,
} from "@/lib/autonomy";
import type { AuditEntry, QueueId } from "@/lib/types";
import { recordAutonomy, useSession } from "@/lib/store";
import { useProduct } from "./common";

type ResponseData = {
  state: Control;
  preview?: Preview;
  entries?: AuditEntry[];
};
export type Request = { agent: QueueId; limit: number };

/** A tightly scoped sentence opens a preview. It never changes authority. */
export function parseAutonomy(text: string): Request | undefined {
  const m = text
    .trim()
    .match(
      /^(?:reminders under (?:€\s*)?(\d{1,6})(?: euros?)? can go without asking|(?:les )?relances de moins de (\d{1,6}) (?:€|euros?) (?:peuvent partir )?sans validation)\.?$/i,
    );
  if (m && Number(m[1] ?? m[2]) > 0)
    return { agent: "reminders", limit: Number(m[1] ?? m[2]) };
}
export default function Autonomy({ request }: { request?: Request }) {
  const { name, t, eur } = useProduct();
  const { decided } = useSession();
  const ref = useRef<HTMLDetailsElement>(null);
  const [state, setState] = useState<Control>();
  const [agent, setAgent] = useState<QueueId>("reminders");
  const [grant, setGrant] = useState<Grant>(initialGrant);
  const [preview, setPreview] = useState<Preview>();
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [page, setPage] = useState(30);
  const active = state?.grants[agent] ?? initialGrant;
  const modes = {
    ask: t("Toujours demander", "Always ask"),
    auto: t("Automatique sous un seuil", "Automatic under a limit"),
    off: t("Désactivé", "Off"),
  };
  const held = !!state?.held.length;
  const automatic = agents.filter((a) => state?.grants[a]?.mode === "auto");
  function edit(g: Grant) {
    setGrant(g);
    setPreview(undefined);
    setError(false);
    setSaved(false);
    setPage(30);
  }
  async function action(payload: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError(false);
    try {
      const res = await fetch("/api/autonomy", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          payload.action === "stop"
            ? payload
            : { ...payload, seen: Object.keys(decided) },
        ),
      });
      if (!res.ok) throw Error();
      const data: ResponseData = await res.json();
      if (data.entries) recordAutonomy(data.entries);
      setState(data.state);
      setPreview(data.preview);
      if (!data.preview) setGrant(data.state.grants[agent] ?? initialGrant);
      setSaved(!data.preview);
    } catch {
      setError(true);
      setPreview(undefined);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/autonomy", { signal: ctrl.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw Error();
        const data: ResponseData = await res.json();
        if (!ctrl.signal.aborted) {
          setState(data.state);
          setGrant(data.state.grants.reminders ?? initialGrant);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setError(true);
      });
    return () => ctrl.abort();
  }, []);
  const release = useEffectEvent(
    (version: number) => void action({ action: "release", version }),
  );
  useEffect(() => {
    if (!state?.held.length) return;
    const start = performance.now();
    const tick = window.setInterval(() => {
      const left = state.remainingMs - (performance.now() - start);
      setSeconds(Math.max(0, Math.ceil(left / 1000)));
      if (left <= 0) {
        window.clearInterval(tick);
        release(state.version);
      }
    }, 250);
    return () => clearInterval(tick);
  }, [state]);
  const suggest = useEffectEvent((suggestion: Request) => {
    if (!ref.current || held) return;
    ref.current.open = true;
    ref.current.scrollIntoView({ block: "nearest" });
    const change: Grant = { mode: "auto", limit: suggestion.limit };
    setAgent(suggestion.agent);
    edit(change);
    void action({ action: "preview", agent: suggestion.agent, grant: change });
  });
  useEffect(() => {
    if (request) suggest(request);
  }, [request]);
  return (
    <section className="b-autonomy fil-card">
      <details ref={ref}>
        <summary className="p-between">
          <strong>{t("Autonomie des agents", "Agent autonomy")}</strong>
          <span className="p-row">
            {automatic.length} {t("en automatique", "automatic")}
            <ChevronDown size={18} />
          </span>
        </summary>
        <div className="b-controls">
          <div className="b-grants">
            {agents.map((id) => (
              <button
                key={id}
                disabled={busy || held || !state}
                aria-pressed={agent === id}
                onClick={() => {
                  setAgent(id);
                  edit(state?.grants[id] ?? initialGrant);
                }}
              >
                <strong>{name(id)}</strong>
                <small>{modes[state?.grants[id]?.mode ?? "ask"]}</small>
              </button>
            ))}
          </div>
          <div>
            <label>
              {name(agent)}
              <select
                value={grant.mode}
                disabled={busy || held || !state}
                onChange={(e) =>
                  edit({ ...grant, mode: e.target.value as Grant["mode"] })
                }
              >
                {(["ask", "auto", "off"] as const).map((mode) => (
                  <option key={mode} value={mode}>
                    {modes[mode]}
                  </option>
                ))}
              </select>
            </label>
            {grant.mode === "auto" && (
              <label>
                {t("Strictement sous (€)", "Strictly below (€)")}
                <input
                  type="number"
                  min={1}
                  max={1000000}
                  step={1}
                  value={grant.limit || ""}
                  disabled={busy || held}
                  onChange={(e) =>
                    edit({ ...grant, limit: Number(e.target.value) })
                  }
                />
              </label>
            )}
            <p className="b-safe">
              <LockKeyhole size={16} />
              {t(
                "Premiers contacts, litiges, remboursements, annulations et données incertaines restent à valider.",
                "First contacts, disputes, refunds, cancellations and uncertain records always need review.",
              )}
            </p>
            <p>
              {t(
                "Seules les relances sur un compte déjà relancé et vérifié sont éligibles. Brouillons internes uniquement. Aucun envoi.",
                "Only verified repeat contacts qualify for reminders. Internal drafts only. Nothing is sent.",
              )}
            </p>
            {grant.mode === "off" && (
              <p>
                {t(
                  "L’équipe conserve la file pour traitement manuel.",
                  "The team keeps the queue for manual review.",
                )}
              </p>
            )}
            {preview && (
              <div className="b-outcome" aria-live="polite">
                <strong>
                  {preview.automatic.length} {t("automatique(s)", "automatic")}{" "}
                  · {preview.manual.length} {t("à vérifier", "manual")}
                </strong>
                {grant.mode === "auto" && (
                  <small>
                    {preview.below} {t("sous", "below")} {eur(grant.limit)} ·{" "}
                    {t("plafond quotidien", "daily cap")} {cap}
                  </small>
                )}
                {preview.automatic.map((id) => (
                  <Link className="p-link" key={id} href={"/case/" + id}>
                    {id}
                    <ArrowRight size={15} />
                  </Link>
                ))}
                <details>
                  <summary>
                    {t(
                      "Voir les dossiers en attente",
                      "Show cases that still wait",
                    )}
                  </summary>
                  <div>
                    {preview.manual.slice(0, page).map((id) => (
                      <Link key={id} href={"/case/" + id}>
                        {id}
                      </Link>
                    ))}
                  </div>
                  {preview.manual.length > page && (
                    <button
                      className="p-link"
                      onClick={() => setPage(page + 50)}
                    >
                      {t("Afficher plus", "Show more")}
                    </button>
                  )}
                </details>
              </div>
            )}
            {!held && (
              <Button
                disabled={
                  busy ||
                  !state ||
                  (grant.mode === "auto" &&
                    (!Number.isInteger(grant.limit) ||
                      grant.limit < 1 ||
                      grant.limit > 1000000))
                }
                onClick={() =>
                  void action(
                    preview
                      ? { action: "apply", token: preview.token }
                      : { action: "preview", agent, grant },
                  )
                }
              >
                {preview
                  ? t("Approuver la règle", "Approve rule")
                  : t("Prévisualiser", "Preview")}
                <ArrowRight size={15} />
              </Button>
            )}
            {saved && !held && (
              <p role="status">
                {t("Règle active", "Current setting")} · {modes[active.mode]} ·{" "}
                {state?.used}/{cap} {t("aujourd’hui", "today")}
              </p>
            )}
          </div>
        </div>
      </details>
      {error && (
        <p role="alert">
          {t(
            "Action non confirmée. Actualisez la page.",
            "Could not confirm. Refresh this page.",
          )}
        </p>
      )}
      {held && (
        <div className="b-hold">
          <strong>
            {state?.held.join(", ")} ·{" "}
            {seconds || Math.ceil((state?.remainingMs ?? 0) / 1000)} s
          </strong>
          <p>
            {t(
              "Laissez cet écran ouvert pendant les 30 secondes de suspension.",
              "Keep this screen open during the 30-second hold.",
            )}
          </p>
          <button
            className="p-link"
            disabled={busy}
            onClick={() => void action({ action: "stop" })}
          >
            <Undo2 size={16} />
            {t(
              "Annuler et repasser en manuel",
              "Undo and restore manual review",
            )}
          </button>
        </div>
      )}
      {automatic.length > 0 && (
        <button
          className="b-stop p-link"
          disabled={busy}
          onClick={() => void action({ action: "stop" })}
        >
          <Square size={16} />
          {t("Arrêter tous les automatismes", "Stop all automation")}
        </button>
      )}
    </section>
  );
}
