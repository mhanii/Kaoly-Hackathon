"use client";
import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useInView } from "motion/react";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import { useLang, Wordmark } from "@/components/ui";
import { useGraphics } from "./Scene";
import type { GalleryControls } from "./FlexCarousel";
import dispatch from "./dispatch.webp";
import quotes from "./quotes.webp";
import billing from "./billing.webp";
import renewals from "./renewals.webp";
import reminders from "./reminders.webp";
import brain from "./brain.webp";

const FlexCarousel = dynamic(() => import("./FlexCarousel"), { ssr: false });
export function Agents() {
  const { t } = useLang();
  const items = [
    {
      id: "dispatch",
      src: dispatch.src,
      title: t("Contrôle planning", "Dispatch guard"),
      detail: t(
        "Vérifie les retours avant le départ.",
        "Checks repeat visits before dispatch.",
      ),
    },
    {
      id: "quotes",
      src: quotes.src,
      title: t("Préparation des devis", "Quote drafter"),
      detail: t(
        "Prépare le devis. Le commercial fixe le prix.",
        "Drafts a quote. Sales sets the price.",
      ),
    },
    {
      id: "billing",
      src: billing.src,
      title: t("Contrôle facturation", "Billing guard"),
      detail: t(
        "Compare la facture au contrat.",
        "Checks invoices against contracts.",
      ),
    },
    {
      id: "renewals",
      src: renewals.src,
      title: t("Suivi des contrats", "Renewal agent"),
      detail: t(
        "Prépare une lettre avant l’échéance estimée.",
        "Drafts a letter before estimated expiry.",
      ),
    },
    {
      id: "reminders",
      src: reminders.src,
      title: t("Relances clients", "Reminder agent"),
      detail: t(
        "Prépare une relance pour les impayés.",
        "Drafts reminders for unpaid invoices.",
      ),
    },
    {
      id: "brain",
      src: brain.src,
      title: t("Gardien des règles", "Brain keeper"),
      detail: t(
        "Teste une nouvelle règle sur vos dossiers.",
        "Tests a proposed rule on your cases.",
      ),
    },
  ];
  const [active, setActive] = useState(0);
  const controls = useRef<GalleryControls>(null);
  const stage = useRef<HTMLDivElement>(null);
  const near = useInView(stage, { once: true, margin: "300px" });
  const graphics = useGraphics();
  const current = items[active];
  const step = (by: number) => {
    if (controls.current) controls.current.step(by);
    else setActive((i) => (i + by + items.length) % items.length);
  };
  return (
    <section className="foyer-agents" id="agents">
      <div className="foyer-width agent-top">
        <h2>{t("Six agents. Une limite.", "Six agents. One limit.")}</h2>
        <p>{t("Rien ne part sans vous.", "Nothing goes out without you.")}</p>
      </div>
      <div className="agent-stage" ref={stage}>
        {near && graphics ? (
          <FlexCarousel
            ref={controls}
            label="Agents"
            items={items}
            onChange={setActive}
            gap={18}
            cardHeight={0.79}
            intro="bloom"
            radius={10}
            liquid={0.55}
            dispersion={0.18}
            lensWidth={0.69}
            lensHeight={0.99}
            tilt={55}
          />
        ) : (
          <Image
            className="agent-static"
            alt={current.title}
            src={current.src}
            width={dispatch.width}
            height={dispatch.height}
            unoptimized
          />
        )}
      </div>
      <div className="agent-controls foyer-width">
        <button
          aria-label={t("Agent précédent", "Previous agent")}
          onClick={() => step(-1)}
        >
          <ArrowLeft />
        </button>
        <div aria-live="polite">
          <Link
            href={
              current.id === "brain" ? "/brain" : "/queue?group=" + current.id
            }
          >
            {current.title} <ArrowUpRight size={20} />
          </Link>
          <p>{current.detail}</p>
        </div>
        <button
          aria-label={t("Agent suivant", "Next agent")}
          onClick={() => step(1)}
        >
          <ArrowRight />
        </button>
      </div>
      <footer className="foyer-width">
        <a href="#top" className="foyer-logo">
          <Wordmark light />
        </a>
        <Link href="/brain">
          {t("Modifier une règle", "Change a company rule")}{" "}
          <ArrowUpRight size={17} />
        </Link>
        <Link href="/queue">
          {t("Ouvrir la file en direct", "Open the live queue")}{" "}
          <ArrowUpRight size={17} />
        </Link>
      </footer>
    </section>
  );
}
