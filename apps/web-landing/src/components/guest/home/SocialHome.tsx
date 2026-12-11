"use client";

import { useHomePoint } from "@/lib/active-location";

import { HomeTopBar, SOCIAL_LENS } from "./CatalogRails";
import { HOME_FRAME } from "./HomeScreen";
import { SocialFeed } from "./SocialFeed";
import { WideHomeHeader } from "./WideHomeHeader";

// HOME › SOCIAL'S SCREEN (MESITA-6440): Home's frame with the Social lens
// lit. Below md the phone's top bar (lens switch and location) is Home's;
// from md Home's wide header (MESITA-6611); under them the feed
// scrolls in its own box (`data-home-scroller`, which the feed's paging
// watches). The feed reads from Home's point: the active location, else the
// browser's fix, else none (the server is then asked with no lat/lng).
export function SocialHome() {
  const point = useHomePoint();
  return (
    <div className={HOME_FRAME} data-home-social>
      {/* Below md the phone's top bar; from md the wide header scrolls with
        the feed (MESITA-6611), its pills linking each lens. */}
      <div className="border-border border-b md:hidden">
        <HomeTopBar lens={SOCIAL_LENS} />
      </div>
      <div
        className="bg-card scrollbar-thin-dark flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-none"
        data-home-scroller
      >
        <WideHomeHeader lens={SOCIAL_LENS}>
          <div className="border-b border-[#ececec] pb-6" />
        </WideHomeHeader>
        <SocialFeed from={point ? { lat: point.lat, lng: point.lng } : null} />
      </div>
    </div>
  );
}
