"use client";
import { Suspense, type ComponentProps } from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { Inbox, CalendarDays, BookOpen } from "lucide-react";
import BrainCore from "@/components/product/BrainCore";

// Keep the existing call signature for screens consuming the shared hook.
export function useLang(): {
  lang: "en" | "fr";
  t: (fr: string, en: string) => string;
} {
  return { lang: "en", t: (_fr, en) => en };
}

export function Shell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={null}>
        <Header />
      </Suspense>
      {children}
    </>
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
  const path = usePathname();
  // The customer joins from a QR code, outside the operator workspace.
  if (path === "/" || (path.startsWith("/me/") && path !== "/me/host"))
    return null;
  return (
    <header className="fil-head">
      <div>
        <Link href="/" className="fil-logo">
          <Wordmark light />
        </Link>
        <nav aria-label="Primary navigation">
          {(
            [
              ["/queue", "Queue", Inbox],
              ["/brain", "Brain", null],
              ["/planning", "Schedule", CalendarDays],
              ["/journal", "Audit log", BookOpen],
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
                {Icon ? (
                  <Icon size={17} />
                ) : (
                  <BrainCore state={active ? "listening" : "idle"} />
                )}
                {name}
              </Link>
            );
          })}
        </nav>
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
