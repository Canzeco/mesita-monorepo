"use client";

import { PlaceDialog } from "./Dialog";
import { usePlaceCopy } from "./copy";

// MAPS ASKS FIRST (MESITA-4448, on the web since MESITA-6437): the place
// screen's Maps tile and its address open Google Maps in a new tab; this says
// so first. Open Google Maps opens it; Not now stays.

/** Google's own hosts: google.com, a country's google.<cc>, google.co.<cc>
 *  or google.com.<cc>, each with or without maps. in front. The suffix is
 *  closed, so a look-alike such as google.evil.com is not Google
 *  (MESITA-6052). */
const GOOGLE_HOST = /^(?:maps\.)?google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

/** A Google Maps address: google.<suffix>/maps, maps.google.<suffix>, the
 *  goo.gl links, over http(s). */
export function isGoogleMapsUrl(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  const host = u.hostname.replace(/^www\./, "");
  if (host === "maps.app.goo.gl") return true;
  if (host === "goo.gl") return u.pathname.startsWith("/maps");
  if (!GOOGLE_HOST.test(host)) return false;
  return host.startsWith("maps.") || u.pathname.startsWith("/maps");
}

export function MapsLeaveModal({
  url,
  placeName,
  onClose,
}: {
  /** The Maps address waiting for a yes; null when closed. */
  url: string | null;
  placeName: string | null;
  onClose: () => void;
}) {
  const t = usePlaceCopy();
  return (
    <PlaceDialog open={url !== null} onClose={onClose} ariaLabel={t("mapsTitle")}>
      <div className="flex flex-col gap-2 px-6 pt-6 pb-4 text-center">
        <p className="text-foreground text-lg font-semibold">{t("mapsTitle")}</p>
        <p className="text-muted-foreground text-sm">
          {placeName ? t("mapsLeaveTo", { place: placeName }) : t("mapsLeave")}
        </p>
      </div>
      <div className="flex flex-col gap-2 px-4 pb-4">
        <button
          type="button"
          className="bg-foreground text-background h-12 rounded-2xl text-base font-semibold"
          onClick={() => {
            if (url) window.open(url, "_blank", "noopener,noreferrer");
            onClose();
          }}
        >
          {t("mapsOpen")}
        </button>
        <button type="button" className="text-muted-foreground h-11 text-base font-semibold" onClick={onClose}>
          {t("notNow")}
        </button>
      </div>
    </PlaceDialog>
  );
}
