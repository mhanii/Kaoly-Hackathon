"use client";

import Image from "next/image";
import { useState, useSyncExternalStore } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useLang } from "@/components/ui";
import { Horse, Stampede, type HorseState } from "@/components/brand/Horse";
import { AgentMark, agents, iconNames, PixelIcon } from "@/components/brand/Icons";
import s from "./studio.module.css";

const states: HorseState[] = ["idle", "listening", "thinking", "found", "blocked", "approved"];
const frames = Array.from({ length: 10 }, (_, i) => i * 50);
const assets = ["mark", "wordmark", "wordmark-light", "favicon", "app-icon", "social"];
const motionQuery = "(prefers-reduced-motion: reduce)";
function subscribe(update: () => void) {
  const media = matchMedia(motionQuery);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

export default function Studio() {
  const { t } = useLang();
  const [state, setState] = useState<HorseState>("thinking");
  const [still, setStill] = useState<number>();
  const [paused, setPaused] = useState(false);
  const [herdPaused, setHerdPaused] = useState(false);
  const [take, setTake] = useState(0);
  const reduced = useSyncExternalStore(
    subscribe,
    () => matchMedia(motionQuery).matches,
    () => true,
  );
  const labels = {
    idle: t("Au repos", "Idle"),
    listening: t("À l’écoute", "Listening"),
    thinking: t("Réflexion", "Thinking"),
    found: t("Trouvé", "Found"),
    blocked: t("Blocage", "Blocked"),
    approved: t("Validé", "Approved"),
  };
  const names = [
    t("Planning", "Dispatch"),
    t("Devis", "Quotes"),
    t("Factures", "Billing"),
    t("Contrats", "Renewals"),
    t("Relances", "Reminders"),
    t("Règles", "Brain"),
  ];
  const files = [
    t("Symbole", "Mark"),
    t("Signature", "Wordmark"),
    t("Sur fond noir", "On black"),
    "Favicon",
    t("Icône", "App icon"),
    t("Partage", "Social"),
  ];
  const replay = state === "blocked" || state === "found" || state === "approved";
  function select(next: HorseState, ms?: number) {
    setState(next);
    setStill(ms);
    setPaused(false);
    setTake((x) => x + 1);
  }
  const resume = paused || still !== undefined;
  return (
    <main className={s.studio}>
      <section className={s.theater}>
        <div className={s.stage}>
          <div className={s.caption}>
            <h1>
              <Image
                src="/brand/wordmark-light.svg"
                alt="churro.ai"
                width={154}
                height={28}
                unoptimized
              />
              <span>/ {t("Mouvement", "Motion")}</span>
            </h1>
            <p aria-live="polite">{labels[state]}</p>
            <div className={s.controls}>
              {reduced ? (
                <span>{t("Mouvement réduit", "Reduced motion")}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => (replay || still !== undefined ? select(state) : setPaused(!paused))}
                >
                  {replay ? <RotateCcw size={15} /> : resume ? <Play size={15} /> : <Pause size={15} />}
                  {replay ? t("Rejouer", "Replay") : resume ? t("Lire", "Play") : "Pause"}
                </button>
              )}
              {[16, 32, 48].map((size) => (
                <Horse key={`${take}-${size}`} {...{ size, state, paused }} elapsedMs={still} />
              ))}
            </div>
          </div>
          <div className={s.horse}>
            <Horse
              key={take}
              state={state}
              paused={paused}
              elapsedMs={still}
              size="100%"
              label={`Churro · ${labels[state]}`}
            />
          </div>
        </div>
        <div className={s.tabs} role="group" aria-label={t("États", "States")}>
          {states.map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={state === value}
              onClick={() => select(value)}
            >
              {labels[value]}
            </button>
          ))}
        </div>
      </section>
      <section>
        <div className={s.row}>
          <h2>{t("Le galop", "The gallop")}</h2>
          <span>{t("Sélectionnez une pose", "Select a pose")}</span>
        </div>
        <div className={s.strip}>
          {frames.map((ms, i) => (
            <button
              type="button"
              key={ms}
              aria-pressed={still === ms}
              onClick={() => select("thinking", ms)}
              aria-label={`${t("Pose", "Frame")} ${i + 1}`}
            >
              <Horse state="thinking" elapsedMs={ms} size="100%" />
            </button>
          ))}
        </div>
      </section>
      <section>
        <div className={s.row}>
          <h2>{t("La cavalcade", "Stampede")}</h2>
          {!reduced && (
            <button
              type="button"
              className={s.playback}
              aria-label={
                herdPaused
                  ? t("Lancer la cavalcade", "Play stampede")
                  : t("Suspendre la cavalcade", "Pause stampede")
              }
              onClick={() => setHerdPaused(!herdPaused)}
            >
              {herdPaused ? <Play size={16} /> : <Pause size={16} />}
            </button>
          )}
        </div>
        <div className={s.stampede}>
          <Stampede
            paused={herdPaused}
            label={t("Churro et les chevaux au galop", "Churro and the herd at full gallop")}
          />
        </div>
      </section>
      <section>
        <h2>{t("Les agents", "The agents")}</h2>
        <div className={s.herd}>
          {agents.map((agent, i) => (
            <figure key={agent}>
              <AgentMark agent={agent} size={80} />
              <figcaption>
                <PixelIcon name={agent} />
                {names[i]}
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
      <section>
        <h2>{t("Icônes et couleurs", "Icons & colour")}</h2>
        <div className={s.colors}>
          {iconNames.map((name) => (
            <PixelIcon key={name} name={name} size={24} label={name} />
          ))}
        </div>
      </section>
      <section>
        <h2>{t("Téléchargements", "Downloads")}</h2>
        <div className={s.files}>
          {assets.map((asset, i) => (
            <div key={asset}>
              <figure data-dark={asset === "wordmark-light"}>
                <Image
                  src={`/brand/${asset}.svg`}
                  unoptimized
                  alt={`churro.ai · ${files[i]}`}
                  width={200}
                  height={100}
                />
              </figure>
              <strong>{files[i]}</strong>
              {["svg", "png"].map((ext) => (
                <a
                  key={ext}
                  download={`churro.ai-${asset}.${ext}`}
                  href={`/brand/${asset}.${ext}`}
                  aria-label={`churro.ai · ${files[i]} ${ext}`}
                >
                  {ext.toUpperCase()}
                </a>
              ))}
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}
