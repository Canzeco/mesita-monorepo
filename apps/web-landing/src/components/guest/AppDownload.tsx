"use client";

import { useT } from "@/i18n/useT";
import { AppQr } from "./AppQr";

// /app, THE DOWNLOAD PAGE (MESITA-6431, MESITA-6435): what Sign in opens, and
// the one address the QR and the store buttons point at. Until J11
// (MESITA-6443) the app is not in the stores: the page says it is coming,
// and the two store buttons are there but inert (aria-disabled, no href).
// At J11 they link the stores and the page sends a phone to its store.

function StoreButton({ name, soon }: { name: string; soon: string }) {
  return (
    <span
      role="link"
      aria-disabled="true"
      className="border-border bg-card text-muted-foreground flex h-14 min-w-44 flex-col items-center justify-center rounded-xl border px-5"
      data-store-button
    >
      <span className="text-foreground text-sm font-semibold">{name}</span>
      <span className="type-label">{soon}</span>
    </span>
  );
}

export function AppDownload() {
  const t = useT();
  return (
    <div
      className="guest-web bg-background flex flex-1 flex-col items-center px-4 py-10 lg:py-16"
      data-guest-app
    >
      <section className="border-border bg-card flex w-full max-w-md flex-col items-center gap-5 rounded-panel border p-6 text-center">
        <h1 className="text-2xl font-semibold tracking-[-0.015em]">{t("guest.app.title")}</h1>
        <p className="text-foreground text-base">{t("guest.app.body")}</p>
        <p className="text-muted-foreground text-sm">{t("guest.app.soon")}</p>
        <div className="flex flex-wrap justify-center gap-3">
          <StoreButton name={t("guest.app.appStore")} soon={t("guest.app.storeSoon")} />
          <StoreButton name={t("guest.app.googlePlay")} soon={t("guest.app.storeSoon")} />
        </div>
        <div className="border-border flex w-full flex-col items-center gap-3 border-t pt-5">
          <p className="text-muted-foreground text-sm">{t("guest.app.scan")}</p>
          <AppQr />
        </div>
      </section>
    </div>
  );
}
