"use client";
import Link from "next/link";
import { useRef, useState, type PointerEvent } from "react";
import {
  useScroll,
  motion,
  useTransform,
  useReducedMotion,
  useSpring,
} from "motion/react";
import { ArrowDown, ArrowUpRight, Pause, Play } from "lucide-react";
import { Horse } from "@/components/brand/Horse";
import { LanguageSwitch, useLang, Wordmark } from "@/components/ui";
import { Scene } from "./Scene";
import { dispute } from "./dispute";

export function Hero() {
  const { t } = useLang();
  const [paused, setPaused] = useState(false);
  const reduced = useReducedMotion();
  const [stride, setStride] = useState<"run" | "brake" | "look" | "rest">(
    "run",
  );
  const [near, setNear] = useState(false);
  const [left, setLeft] = useState(true);
  const horse = useRef<HTMLButtonElement>(null);
  const lean = useSpring(0, { stiffness: 155, damping: 17 });
  const nod = useSpring(0, { stiffness: 135, damping: 14 });
  const moving = !reduced && !paused;
  const pose = reduced
    ? "idle"
    : stride === "run"
      ? "thinking"
      : stride === "brake"
        ? "blocked"
        : stride === "look"
          ? "listening"
          : near
            ? "found"
            : "idle";
  function watch(event: PointerEvent) {
    if (
      !moving ||
      event.pointerType !== "mouse" ||
      stride !== "rest" ||
      !horse.current
    )
      return;
    const r = horse.current.getBoundingClientRect();
    const x = (event.clientX - r.left) / r.width;
    const y = (event.clientY - r.top) / r.height;
    // Dead zone at the shoulders keeps Churro from flickering between poses.
    if (x < 0.36 || x > 0.64) setLeft(x < 0.5);
    setNear(x > 0.05 && x < 0.95 && y > 0.05 && y < 0.85);
    lean.set(Math.min(0.5, Math.max(-0.5, x - 0.5)) * 6);
    nod.set(Math.min(0.6, Math.max(-0.35, y - 0.3)) * (left ? -6 : 6));
  }
  function resetPose() {
    setNear(false);
    lean.set(0);
    nod.set(0);
  }

  const section = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: section,
    offset: ["start start", "end start"],
  });
  const travel = useTransform(scrollYProgress, [0, 1], ["0%", "16%"]);
  const lift = useTransform(scrollYProgress, [0, 1], ["0%", "-12%"]);
  return (
    <section
      className="foyer-hero"
      ref={section}
      onPointerMove={watch}
      onPointerLeave={resetPose}
    >
      <Scene paused={paused}>
        <header className="foyer-header foyer-width">
          <Link className="foyer-logo" href="/">
            <Wordmark light />
          </Link>
          <nav aria-label={t("Découvrir", "Explore")}>
            <a href="/walkthrough.html">{t("Visite guidée", "Walkthrough")}</a>
            <a href="#cases">{t("Les dossiers", "Cases")}</a>
            <a href="#agents">{t("Les agents", "Agents")}</a>
            <Link href="/brain">{t("Les règles", "Company brain")}</Link>
          </nav>
          <div className="foyer-utilities">
            <Link href="/queue">
              {t("File", "Queue")} <ArrowUpRight size={16} />
            </Link>
            <LanguageSwitch />
          </div>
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
                "Un client conteste une facture. Churro en retrouve quatre à vérifier dans votre CRM.",
                "A customer disputes one invoice. Churro finds four to check in your CRM.",
              )}
            </p>
            <Link className="foyer-action" href={`/case/${dispute.id}`}>
              {t("Ouvrir l’enquête", "Open the investigation")}
              <ArrowUpRight size={21} />
            </Link>
          </motion.div>
          <motion.button
            className="foyer-stallion"
            ref={horse}
            style={{ y: travel }}
            aria-disabled={paused}
            aria-label={t(
              "Rejouer le galop de Churro",
              "Replay Churro’s gallop",
            )}
            onAnimationEnd={(e) => {
              if (e.animationName === "gallop-in") setStride("brake");
              if (e.animationName === "brake") setStride("look");
              if (e.animationName === "greet") setStride("rest");
            }}
            onClick={() => {
              if (!moving) return;
              resetPose();
              setLeft(true);
              setStride("run");
            }}
          >
            <motion.span style={{ skewX: lean, rotate: nod }} data-left={left}>
              <Horse
                size="100%"
                className={`stride-${stride}`}
                paused={paused}
                state={pose}
                style={{ animationPlayState: paused ? "paused" : "running" }}
              />
            </motion.span>
          </motion.button>
        </div>
        <div className="foyer-bottom foyer-width">
          <a href="#proof">
            <ArrowDown size={18} />
            {t("Voir les preuves", "See the evidence")}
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
