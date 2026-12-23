"use client";

import { useEffect } from "react";
import { useT } from "@/i18n/I18nProvider";

export default function RouteError({ error }: { error: Error & { digest?: string } }) {
  const t = useT();
  useEffect(() => console.error("[rewards route-error]", error), [error]);
  return (
    <main className="card" role="alert">
      <h1>{t("error.title")}</h1>
      <p className="soft">{t("error.line")}</p>
      <button type="button" className="go" onClick={() => window.location.reload()}>
        {t("button.reload")}
      </button>
    </main>
  );
}
