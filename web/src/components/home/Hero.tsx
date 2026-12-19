"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import {
  useScroll,
  motion,
  useTransform,
  useReducedMotion,
} from "motion/react";
import { ArrowDown, ArrowUpRight, Pause, Play } from "lucide-react";
import { Horse } from "@/components/brand/Horse";
import { LanguageSwitch, useLang } from "@/components/ui";
import { Scene } from "./Scene";

export function QueueLink() {
  const { t } = useLang();
  return (
    <Link className="foyer-action" href="/queue">
      {t("Ouvrir la file en direct", "Open the live queue")}
      <ArrowUpRight size={21} />
    </Link>
  );
}

export function Hero() {
  const { t } = useLang();
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const section = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: section,
    offset: ["start start", "end start"],
  });
  const travel = useTransform(scrollYProgress, [0, 1], ["0%", "36%"]);
  const lift = useTransform(scrollYProgress, [0, 1], ["0%", "-18%"]);
  return (
    <section className="foyer-hero" ref={section}>
      <Scene paused={paused}>
        <header className="foyer-header foyer-width">
          <Link className="foyer-logo" href="/">
            Le Fil
          </Link>
          <nav aria-label={t("Découvrir", "Explore")}>
            <a href="#proof">{t("Démonstration", "How it works")}</a>
            <a href="#cases">{t("Les dossiers", "Cases")}</a>
            <a href="#agents">{t("Les agents", "Agents")}</a>
            <Link href="/brain">{t("Les règles", "Company brain")}</Link>
          </nav>
          <LanguageSwitch />
        </header>
        <div className="foyer-stage foyer-width">
          <motion.div
            className="foyer-copy"
            style={reduced ? undefined : { y: lift }}
          >
            <h1>
              {t("L’IA prépare.", "AI drafts.")}
              <br />
              {t("Vous décidez.", "You decide.")}
            </h1>
            <p>
              {t(
                "Gardez votre CRM. Nos agents repèrent les oublis entre agences et vous proposent une action.",
                "Keep your CRM. Our agents catch what slips between teams and put it up for approval.",
              )}
            </p>
            <QueueLink />
          </motion.div>
          <motion.div
            className="foyer-stallion"
            style={reduced ? undefined : { y: travel }}
          >
            <Horse
              size="100%"
              paused={paused || !!reduced}
              label={t("Le cheval orange de Le Fil", "Le Fil’s orange horse")}
            />
          </motion.div>
        </div>
        <div className="foyer-bottom foyer-width">
          <a href="#proof">
            <ArrowDown size={18} />
            {t("Voir un dossier Brévane", "See a Brévane case")}
          </a>
          {!reduced && (
            <button
              onClick={() => setPaused((p) => !p)}
              aria-label={
                paused
                  ? t("Relancer les animations", "Play animation")
                  : t("Mettre en pause", "Pause animation")
              }
            >
              {paused ? <Play size={16} /> : <Pause size={16} />}
            </button>
          )}
        </div>
      </Scene>
    </section>
  );
}
