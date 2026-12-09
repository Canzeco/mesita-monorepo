"use client";

import { useHomePoint } from "@/lib/active-location";

import { HomeTopBar, SOCIAL_LENS } from "./CatalogRails";
import { HOME_FRAME } from "./HomeScreen";
import { SocialFeed } from "./SocialFeed";

// HOME › SOCIAL'S SCREEN (MESITA-6440): Home's frame with the Social lens
// lit. The top bar (lens switch and location) is Home's; under them the feed
// scrolls in its own box (`data-home-scroller`, which the feed's paging
// watches). The feed reads from Home's point: the active location, else the
// browser's fix, else none (the server is then asked with no lat/lng).
export function SocialHome() {
  const point = useHomePoint();
  return (
    <div className={HOME_FRAME} data-home-social>
      <div className="border-border border-b">
        <HomeTopBar lens={SOCIAL_LENS} />
      </div>
      <div
        className="bg-card scrollbar-thin-dark flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-none"
        data-home-scroller
      >
        <SocialFeed from={point ? { lat: point.lat, lng: point.lng } : null} />
      </div>
    </div>
  );
}
