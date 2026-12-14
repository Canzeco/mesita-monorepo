"use client";

import { useT } from "@/i18n/useT";
import { Accent, AppListing } from "./AppListing";
import { PhotoPage } from "./PhotoPage";

// /app, THE CONSUMERS PAGE: the menus' Consumer App and the one address the
// QR points at, drawn by AppListing since MESITA-6889. The photo page under a
// link's hand-off or a Referrals code stays here.

/** The Consumers page. Under a link's hand-off or a Referrals code
 *  (`embedded`) it is the photo alone (PhotoPage); at /app it is the app
 *  listing (AppListing, MESITA-6889). */
export function AppDownload({ embedded = false }: { embedded?: boolean }) {
  const t = useT();
  if (!embedded) return <AppListing kind="consumer" />;
  return (
    <PhotoPage
      photo="/guest/consumers.webp"
      title={<Accent text={t("guest.apps.consumerLine")} />}
      line={t("guest.apps.consumerWhere")}
      soon={t("guest.apps.soonLine")}
      bar
      embedded
      data-guest-app
    />
  );
}
