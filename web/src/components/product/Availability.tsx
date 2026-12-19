"use client";
import Link from "next/link";
import { useLang } from "@/components/ui";
import Horse from "@/components/brand/Horse";
import "./product.css";

export function SigningUnavailable() {
  const { t } = useLang();
  return (
    <main className="product p-empty">
      <Horse state="blocked" size={84} style={{ margin: "0 auto 20px" }} />
      <h1>{t("Validation indisponible", "Approvals unavailable")}</h1>
      <p>
        {t(
          "La signature des décisions doit être configurée sur le serveur.",
          "Decision signing needs to be configured on the server.",
        )}
      </p>
      <Link href="/planning" className="p-link">
        {t("Voir le planning", "View schedule")}
      </Link>
    </main>
  );
}
