"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { useScroll, motion, useTransform } from "motion/react";
import { ArrowDown, ArrowUpRight, Pause, Play } from "lucide-react";
import { Horse } from "@/components/brand/Horse";
import { LanguageSwitch, useLang, Wordmark } from "@/components/ui";
import { Scene } from "./Scene";

function QueueLink() {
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

  const section = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: section,
    offset: ["start start", "end start"],
  });
  const travel = useTransform(scrollYProgress, [0, 1], ["0%", "16%"]);
  const lift = useTransform(scrollYProgress, [0, 1], ["0%", "-12%"]);
  return (
    <section className="foyer-hero" ref={section}>
      <Scene paused={paused}>
        <header className="foyer-header foyer-width">
          <Link className="foyer-logo" href="/">
            <Wordmark light />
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
          <motion.div className="foyer-copy" style={{ y: lift }}>
            <h1>
              {t("L’IA prépare.", "AI drafts.")}
              <br />
              {t("Vous décidez.", "You decide.")}
            </h1>
            <p>
              {t(
                "Vos agents repèrent les impayés et les visites en double dans votre CRM.",
                "Keep your CRM. Agents flag overdue invoices and repeat visits across branches.",
              )}
            </p>
            <QueueLink />
          </motion.div>
          <motion.div className="foyer-stallion" style={{ y: travel }}>
            <Horse
              size="100%"
              paused={paused}
              label={t(
                "Le cheval orange de churro.ai",
                "The orange horse of churro.ai",
              )}
            />
          </motion.div>
        </div>
        <div className="foyer-bottom foyer-width">
          <a href="#proof">
            <ArrowDown size={18} />
            {t("Voir un dossier Brévane", "See a Brévane case")}
          </a>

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
        </div>
      </Scene>
    </section>
  );
}
