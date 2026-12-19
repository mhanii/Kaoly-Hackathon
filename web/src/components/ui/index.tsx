"use client";
import {
  createContext,
  useState,
  useEffect,
  useContext,
  type ComponentProps,
} from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, Mic, BookOpen, Route } from "lucide-react";
type Lang = "fr" | "en";
const Context = createContext<Lang>("fr");
export function useLang() {
  const lang = useContext(Context);
  return { lang, t: (fr: string, en: string) => (lang === "fr" ? fr : en) };
}
export function Shell({ children }: { children: React.ReactNode }) {
  const [lang, set] = useState<Lang>("fr");
  useEffect(() => {
    if (localStorage.getItem("fil-language") === "en") set("en");
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <Context.Provider value={lang}>
      <Header
        change={() => {
          const l = lang === "fr" ? "en" : "fr";
          set(l);
          localStorage.setItem("fil-language", l);
        }}
      />
      {children}
    </Context.Provider>
  );
}
function Header({ change }: { change: () => void }) {
  const { lang, t } = useLang(),
    path = usePathname();
  return (
    <header className="fil-head">
      <div>
        <Link href="/" className="fil-logo">
          <Route /> Le Fil
        </Link>
        <nav>
          {(
            [
              ["/", t("Planning", "Schedule"), CalendarDays],
              ["/technicien", t("Technicien", "Technician"), Mic],
              ["/journal", t("Journal", "Activity"), BookOpen],
            ] as const
          ).map(([href, name, Icon]) => (
            <Link
              key={href}
              href={href}
              aria-current={
                path === href || (href === "/" && path.startsWith("/fil/"))
                  ? "page"
                  : undefined
              }
            >
              <Icon size={17} />
              {name}
            </Link>
          ))}
        </nav>
        <button
          onClick={change}
          aria-label={t("Switch to English", "Passer en français")}
        >
          <b data-active={lang === "fr"}>FR</b> /{" "}
          <b data-active={lang === "en"}>EN</b>
        </button>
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
