"use client";
import {
  createContext,
  Suspense,
  useSyncExternalStore,
  useEffect,
  useContext,
  type ComponentProps,
} from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import {
  Inbox,
  SlidersHorizontal,
  CalendarDays,
  BookOpen,
  Globe2,
} from "lucide-react";

type Lang = "en" | "fr";
const Context = createContext<Lang>("en");

export function useLang() {
  const lang = useContext(Context);
  return { lang, t: (fr: string, en: string) => (lang === "fr" ? fr : en) };
}

function subscribe(listener: () => void) {
  window.addEventListener("storage", listener);
  window.addEventListener("fil-language", listener);
  return () => {
    window.removeEventListener("storage", listener);
    window.removeEventListener("fil-language", listener);
  };
}

function readLanguage(): Lang {
  try {
    return localStorage.getItem("fil-language") === "fr" ? "fr" : "en";
  } catch {
    return "en";
  }
}

export function Shell({ children }: { children: React.ReactNode }) {
  const lang = useSyncExternalStore(
    subscribe,
    readLanguage,
    () => "en" as const,
  );
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <Context.Provider value={lang}>
      <Suspense fallback={null}>
        <Header />
      </Suspense>
      {children}
    </Context.Provider>
  );
}

export function LanguageSwitch() {
  const { lang, t } = useLang();
  const change = () => {
    try {
      localStorage.setItem("fil-language", lang === "en" ? "fr" : "en");
    } catch {
      return;
    }
    window.dispatchEvent(new Event("fil-language"));
  };
  return (
    <button
      type="button"
      className="fil-language"
      onClick={change}
      aria-label={t("Switch to English", "Passer en français")}
    >
      <Globe2 size={16} />
      <span data-active={lang === "en"}>EN</span>
      <span aria-hidden="true">/</span>
      <span data-active={lang === "fr"}>FR</span>
    </button>
  );
}

export function Wordmark({ light = false }: { light?: boolean }) {
  return (
    <Image
      src={light ? "/brand/wordmark-light.svg" : "/brand/wordmark.svg"}
      unoptimized
      alt="churro.ai"
      width={light ? 143 : 110}
      height={light ? 26 : 20}
    />
  );
}

function Header() {
  const { t } = useLang();
  const path = usePathname();
  // The customer joins from a QR code, outside the operator workspace.
  if (path === "/" || (path.startsWith("/me/") && path !== "/me/host"))
    return null;
  return (
    <header className="fil-head">
      <div>
        <Link href="/" className="fil-logo">
          <Wordmark />
        </Link>
        <nav aria-label={t("Navigation principale", "Primary navigation")}>
          {(
            [
              ["/queue", t("File", "Queue"), Inbox],
              ["/brain", t("Cerveau", "Brain"), SlidersHorizontal],
              ["/planning", t("Planning", "Schedule"), CalendarDays],
              ["/journal", t("Journal", "Audit log"), BookOpen],
            ] as const
          ).map(([href, name, Icon]) => {
            const active =
              path === href ||
              (href === "/queue" &&
                (path.startsWith("/case/") || path.startsWith("/fil/")));
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
              >
                <Icon size={17} />
                {name}
              </Link>
            );
          })}
        </nav>
        <LanguageSwitch />
      </div>
    </header>
  );
}

export function Button({
  className = "",
  variant = "primary",
  ...props
}: ComponentProps<"button"> & { variant?: "primary" | "secondary" }) {
  return <button className={`fil-btn ${variant} ${className}`} {...props} />;
}

export function Card({ className = "", ...props }: ComponentProps<"div">) {
  return <div className={"fil-card " + className} {...props} />;
}

export function Badge({
  className = "",
  tone = "info",
  ...props
}: ComponentProps<"span"> & { tone?: "info" | "warn" | "block" | "success" }) {
  return <span className={`fil-badge ${tone} ${className}`} {...props} />;
}
