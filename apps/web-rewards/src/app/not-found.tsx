"use client";

import { useT } from "@/i18n/I18nProvider";

export default function NotFound() {
  const t = useT();
  return (
    <main className="card">
      <h1>{t("card.none")}</h1>
    </main>
  );
}
