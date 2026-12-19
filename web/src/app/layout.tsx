import "./globals.css";
import { Shell } from "@/components/ui";

export const metadata = {
  title: "churro.ai · Controlled AI Agents",
  icons: { icon: "/brand/favicon.svg", apple: "/brand/app-icon.png" },
  description:
    "Controlled AI agents on top of your CRM: source row, company rule, agent draft, human approval, audit log.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
