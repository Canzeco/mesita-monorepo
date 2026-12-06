"use client";

import { useEffect } from "react";
import { useT } from "@/i18n/I18nProvider";

// A render crash on /bill or /pay (MESITA-6133) lands here, not on Next's
// bare error page. Reload re-fetches the same URL, so the waiter keeps the
// bill link; the layout above stays, so the page speaks the waiter's language.
export default function RouteError({ error }: { error: Error & { digest?: string } }) {
  const t = useT();
  useEffect(() => {
    console.error("[visit/route-error]", error);
  }, [error]);
  return (
    <div role="alert" style={{ textAlign: "center", padding: "24px 12px" }}>
      <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>{t("error.title")}</h1>
      <p style={{ margin: "0 0 16px" }}>{t("error.line")}</p>
      <button type="button" onClick={() => window.location.reload()}>
        {t("error.reload")}
      </button>
    </div>
  );
}
