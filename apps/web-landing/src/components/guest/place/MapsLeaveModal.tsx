"use client";

import { buttonLook } from "@/components/ui/button";
import { ArrowUpRight, MapPin } from "lucide-react";
import { IconTile } from "../modal/parts";
import { PlaceDialog } from "./Dialog";
import { usePlaceCopy } from "./copy";

// MAPS ASKS FIRST (MESITA-4448): the place
// screen's Maps tile and its address open Google Maps in a new tab; this says
// so first. Open Google Maps opens it; Not now stays.

/** Google's own hosts: google.com, a country's google.<cc>, google.co.<cc>
 *  or google.com.<cc>, each with or without maps. in front. The suffix is
 *  closed, so a look-alike such as google.evil.com is not Google
 *  (MESITA-6052). */
const GOOGLE_HOST =
  /^(?:maps\.)?google\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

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
    <PlaceDialog
      open={url !== null}
      onClose={onClose}
      ariaLabel={t("mapsTitle")}
    >
      <div className="flex flex-col gap-4 p-6">
        <IconTile Icon={MapPin} />
        <div className="flex flex-col gap-2">
          <p className="text-ds-title-2 font-bold">
            {t("mapsTitle")}
          </p>
          <p className="text-ds-muted text-ds-subhead">
            {placeName
              ? t("mapsLeaveTo", { place: placeName })
              : t("mapsLeave")}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className={buttonLook("primary", { full: true })}
            onClick={() => {
              if (url) window.open(url, "_blank", "noopener,noreferrer");
              onClose();
            }}
          >
            {t("mapsOpen")}
            <ArrowUpRight
              aria-hidden
              className="size-[18px]"
              strokeWidth={2.1}
            />
          </button>
          <button type="button" className={buttonLook("plain", { full: true })} onClick={onClose}>
            {t("notNow")}
          </button>
        </div>
      </div>
    </PlaceDialog>
  );
}
