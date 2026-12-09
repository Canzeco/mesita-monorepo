"use client";

import { useT } from "@/i18n/useT";
import { useHomePoint } from "@/lib/active-location";

import { HomeLensBar, SOCIAL_LENS } from "./CatalogRails";
import { HOME_FRAME } from "./HomeScreen";
import { LocationPicker } from "./LocationPicker";
import { SocialFeed } from "./SocialFeed";

// HOME › SOCIAL'S SCREEN (MESITA-6440): Home's frame with the Social lens
// lit. The location band and the lens bar are Home's; under them the feed
// scrolls in its own box (`data-home-scroller`, which the feed's paging
// watches). The feed reads from Home's point: the active location, else the
// browser's fix, else none (the server is then asked with no lat/lng).
export function SocialHome() {
  const t = useT();
  const point = useHomePoint();
  return (
    <div className={HOME_FRAME} data-home-social>
      <div className="bg-card border-border flex h-14 shrink-0 items-center gap-3 border-b pr-2 pl-4" data-home-header>
        <h1 className="sr-only">{t("home.title")}</h1>
        <LocationPicker />
      </div>
      <HomeLensBar lens={SOCIAL_LENS} />
      <div
        className="bg-card scrollbar-thin-dark flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-none"
        data-home-scroller
      >
        <SocialFeed from={point ? { lat: point.lat, lng: point.lng } : null} />
      </div>
    </div>
  );
}
