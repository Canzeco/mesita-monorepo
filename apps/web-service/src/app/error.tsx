"use client";

import { useEffect } from "react";
import { useT } from "@/i18n/I18nProvider";

// A render crash on any page lands here, not on Next's bare error page.
// Reload re-fetches the same URL, so the waiter keeps the bill link; the layout above stays, so the page speaks the waiter's language.
export default function RouteError({ error }: { error: Error & { digest?: string } }) {
  const t = useT();
  useEffect(() => {
    console.error("[visit/route-error]", error);
  }, [error]);
  return (
    <div role="alert" style={{ textAlign: "center", padding: "var(--ds-space-2xl) var(--ds-space-md)" }}>
      <h1 style={{ fontSize: "var(--ds-text-title-3)", lineHeight: "var(--ds-text-title-3--line-height)", margin: "0 0 var(--ds-space-sm)" }}>{t("error.title")}</h1>
      <p style={{ margin: "0 0 var(--ds-space-lg)" }}>{t("error.line")}</p>
      <button type="button" onClick={() => window.location.reload()}>
        {t("error.reload")}
      </button>
    </div>
  );
}
