"use client";

import { useT } from "@/i18n/useT";
import { AppQr } from "./AppQr";

// GET THE APP, IN THE EMPTY RIGHT COLUMN (MESITA-6431): what the desktop's
// place column shows while no place is selected. One panel: the title, one
// line, the QR to mesita.ai/app.
export function GetTheApp() {
  const t = useT();
  return (
    <section
      aria-labelledby="get-the-app-title"
      className="border-border bg-card flex flex-col items-center gap-4 rounded-panel border p-6 text-center"
      data-get-the-app
    >
      <h2 id="get-the-app-title" className="text-lg font-semibold">
        {t("guest.getApp.title")}
      </h2>
      <p className="text-muted-foreground text-sm">{t("guest.getApp.body")}</p>
      <AppQr />
    </section>
  );
}
