import "./globals.css";
import { Shell } from "@/components/ui";
export const metadata = {
  title: "Le Fil · Interventions",
  description: "Planning, suivi et décisions",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
