"use client";
import { useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
  const router = useRouter();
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
  const near = useInView(stage, { once: true, margin: "850px" });
  const graphics = useGraphics();
  const [staticOnly, setStaticOnly] = useState(false);
  const current = items[active];
  const destination = (id: string) =>
    id === "brain" ? "/brain" : "/queue?group=" + id;
  const href = destination(current.id);
  const step = (by: number) => {
    if (controls.current && stage.current?.querySelector("[data-painted]")) {
      controls.current.step(by);
    } else {
      setStaticOnly(true);
      setActive((i) => (i + by + items.length) % items.length);
    }
  };
  return (
    <section className="foyer-agents" id="agents">
      <div className="foyer-width agent-top">
        <h2>{t("L’équipe de Churro.", "Churro’s team.")}</h2>
        <div className="agent-arrows">
          <button
            aria-label={t("Agent précédent", "Previous agent")}
            onClick={() => step(-1)}
          >
            <ArrowLeft />
          </button>
          <button
            aria-label={t("Agent suivant", "Next agent")}
            onClick={() => step(1)}
          >
            <ArrowRight />
          </button>
        </div>
      </div>
      <div className="agent-stage" ref={stage}>
        <div className="agent-strip">
          {[-3, -2, -1, 0, 1, 2, 3].map((offset) => {
            const item = items[(active + offset + items.length) % items.length];
            return (
              <button
                key={offset}
                aria-label={item.title}
                tabIndex={-1}
                onClick={() => (offset ? step(offset) : router.push(href))}
                style={{
                  transform: `translateY(${offset * offset * 1.5}%) rotate(${offset * 2.8}deg)`,
                }}
              >
                <Image
                  alt=""
                  src={item.src}
                  width={dispatch.width}
                  height={dispatch.height}
                  unoptimized
                />
              </button>
            );
          })}
        </div>
        {near && graphics && !staticOnly && (
          <FlexCarousel
            ref={controls}
            label="Agents"
            items={items}
            onChange={setActive}
            focusOnClick={false}
            onSelect={(index) => router.push(destination(items[index].id))}
            gap={14}
            cardHeight={0.84}
            intro="none"
            radius={16}
            liquid={0.55}
            dispersion={0.09}
            bend={0.2}
            lensWidth={0.6}
            lensHeight={1.02}
            tilt={54}
          />
        )}
      </div>
      <div className="agent-controls foyer-width">
        <div aria-live="polite">
          <Link href={href}>
            {current.title} <ArrowUpRight size={20} />
          </Link>
          <p>{current.detail}</p>
        </div>
      </div>
      <footer className="foyer-width">
        <a href="#top" className="foyer-logo">
          <Wordmark light />
        </a>
        <a href="/walkthrough.html">
          {t("Visite guidée", "Walkthrough")} <ArrowUpRight size={17} />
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
