"use client";

import { Horse } from "@/components/brand/Horse";
import { useLang } from "@/components/ui";

export default function Loading() {
  const { t } = useLang();
  return (
    <div
      role="status"
      style={{ display: "grid", placeItems: "center", minHeight: "60svh" }}
    >
      <Horse state="thinking" size={72} label={t("Chargement…", "Loading…")} />
    </div>
  );
}
