import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Wordmark } from "@/components/ui";
import dispatch from "./dispatch.webp";
import quotes from "./quotes.webp";
import billing from "./billing.webp";
import renewals from "./renewals.webp";
import reminders from "./reminders.webp";
import brain from "./brain.webp";

export function Agents() {
  const items = [
    {
      id: "dispatch",
      src: dispatch,
      title: "Dispatch guard",
      detail: "Checks repeat visits before dispatch.",
    },
    {
      id: "quotes",
      src: quotes,
      title: "Quote drafter",
      detail: "Drafts a quote. Sales sets the price.",
    },
    {
      id: "billing",
      src: billing,
      title: "Billing guard",
      detail: "Checks invoices against contracts.",
    },
    {
      id: "renewals",
      src: renewals,
      title: "Renewal agent",
      detail: "Drafts a letter before estimated expiry.",
    },
    {
      id: "reminders",
      src: reminders,
      title: "Reminder agent",
      detail: "Drafts reminders for unpaid invoices.",
    },
    {
      id: "brain",
      src: brain,
      title: "Brain keeper",
      detail: "Tests a proposed rule on your cases.",
    },
  ];
  return (
    <section className="foyer-agents" id="agents">
      <div className="foyer-width agent-top">
        <h2>Churro’s team.</h2>
      </div>
      <div className="team-row">
        {/* Two identical halves: the row slides by one half, then starts over unnoticed. */}
        <div className="team-track">
          {[0, 1].map((half) => (
            <ul key={half} aria-hidden={half === 1}>
              {items.map((item) => (
                <li key={item.id}>
                  <Link
                    href={item.id === "brain" ? "/brain" : "/queue?group=" + item.id}
                    tabIndex={half ? -1 : undefined}
                  >
                    <Image alt="" src={item.src} unoptimized />
                    <strong>{item.title}</strong>
                    <span>{item.detail}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ))}
        </div>
      </div>
      <footer className="foyer-width">
        <a href="#top" className="foyer-logo">
          <Wordmark light />
        </a>
        <a href="/walkthrough.html">
          Walkthrough <ArrowUpRight size={17} />
        </a>
        <Link href="/brain">
          Change a company rule <ArrowUpRight size={17} />
        </Link>
        <Link href="/queue">
          Open the live queue <ArrowUpRight size={17} />
        </Link>
      </footer>
    </section>
  );
}
