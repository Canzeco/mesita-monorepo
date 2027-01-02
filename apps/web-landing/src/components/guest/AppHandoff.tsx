"use client";

import { buttonLook } from "@/components/ui/button";
import { useT } from "@/i18n/useT";
import { AppDownload } from "./AppDownload";

// AN APP-ONLY LINK ON THE GUEST WEB (MESITA-6439): a reservation, a table's
// QR, a receipt, the wallet, Me, saved places. The web is browse-only, so it
// shows the /app page, in the frame, with one line above it and the same
// path in the app (mesita://…) for a phone that already has it. The link is
// built by lib/app-return.ts guestAppLink, never from the raw address.
export function AppHandoff({ link }: { link: string }) {
  const t = useT();
  return (
    <div className="flex flex-1 flex-col" data-app-handoff>
      <div className="guest-web bg-background flex flex-col items-center gap-2 px-4 pt-10 text-center lg:pt-16">
        <p className="text-ds-callout">{t("guest.handoff.title")}</p>
        <a
          href={link}
          className={buttonLook("plain", { size: "small" })}
        >
          {t("guest.handoff.open")}
        </a>
      </div>
      <AppDownload />
    </div>
  );
}
