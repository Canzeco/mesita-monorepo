"use client";

import { useT } from "@/i18n/useT";
import { LocalDialog } from "@/components/consumer/overlay/LocalOverlay";
import { PhotoSignCard } from "@/components/consumer/anonymous/PhotoSignCard";

// MAPS ASKS FIRST (Pato, 2026-11-19, MESITA-4448: "when clicking maps,
// display a confirmation modal explanation that will be redirected to
// Google Maps"). The place screen's Maps tile and its address both open
// Google Maps in a new tab; this says so first, on the mountain card every
// modal wears (MESITA-4338). Open Google Maps opens it; Not now stays.

/** Google's own hosts: google.com, a country's google.<cc>, google.co.<cc>
 *  or google.com.<cc>, each with or without maps. in front. The suffix is
 *  closed (com, or a two-letter country code under nothing, co. or com.), so
 *  a look-alike such as google.evil.com or maps.google.attacker.net is not
 *  Google and never gets the "Open Google Maps" ask (MESITA-6052). */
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
  const t = useT();
  return (
    <LocalDialog open={url !== null} onClose={onClose} ariaLabel={t("place.maps.title")}>
      <PhotoSignCard
        title={t("place.maps.title")}
        line={placeName ? t("place.maps.leaveTo", { place: placeName }) : t("place.maps.leave")}
        actionLabel="Open Google Maps"
        onSignIn={() => {
          if (url) window.open(url, "_blank", "noopener,noreferrer");
          onClose();
        }}
        secondLabel="Not now"
        onSecond={onClose}
      />
    </LocalDialog>
  );
}
