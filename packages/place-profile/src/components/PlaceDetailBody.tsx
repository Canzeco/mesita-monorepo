"use client";

import type React from "react";
import { useRef, useState } from "react";

import type { PlaceActions } from "../actions";
import { usePlaceProfileT } from "../i18n";
import { cn } from "../lib/cn";
import { AboutBox } from "./AboutBox";
import type { PlaceDetail } from "../place-detail";

import { LocationBox, HoursBox } from "./place-detail/location-hours";
import { PopularTimesBox } from "./place-detail/popular-times";
import { MediaBox } from "./place-detail/media";
import { ProfileSummary } from "./place-detail/profile-summary";
import { GoogleReviewsBox } from "./place-detail/reviews";
import { PlaceEmptyScreen } from "./place-detail/empty-screen";
import { PlaceTabBar, type PlaceTab } from "./place-detail/tabs";
import { SoonScreen } from "./place-detail/soon-screen";
import { WIDE } from "./place-detail/wide";
import { Users } from "lucide-react";
import { LinksBox, ScoreBox, StatsBox, TagsBox } from "./place-detail/tags-links-meta";
import { MesitaActions, PLACE_STICKY_BLOCK_CLASS, PLACE_STICKY_ROW_CLASS } from "./place-detail/ProfileActions";

// Pure presentation for the place detail surface, laid out like an
// Instagram profile. Callers render their own top bar above this; there is
// no pinned action bar below it. Optional callbacks keep Reserve, vote,
// menus, and links live; omitting them leaves those controls visible and
// inert.
// Everything here SCROLLS:
//
//   1. Profile summary — name in page chrome; photo + Google/Instagram/
//      Facebook (on every tab, MESITA-2334); swipe-style tags; then one
//      row of actions: the heart,
//      Reserve · Directions, then Contact (MESITA-2618/2619/2623; no
//      pinned bar).
//   2. The sticky strip, Overview · Reviews · Products (Soon) · Vouchers,
//      for every place (MESITA-2332, MESITA-3201). A place guests can open is
//      built: Create runs the whole pipeline and the place stays hidden
//      while it builds (MESITA-6926), so there is no Creating state here.
//   3. The active tab's boxes.

export function PlaceDetailBody({
  place,
  actions,
  footer,
  wide = false,
}: {
  place: PlaceDetail;
  actions?: PlaceActions;
  /** Social v1's line (MESITA-2442), in the profile summary. */
  /** The host's More card, last in this column on every tab (MESITA-4508).
   *  Overview's own last card is still Score, above it. */
  footer?: React.ReactNode;
  /** Two columns from lg (place-detail/wide.ts); PlaceProfile's root is the
   *  grid these parts sit in. */
  wide?: boolean;
}) {
  const [tab, setTab] = useState<PlaceTab>("place");
  const t = usePlaceProfileT();
  // Wide, the boxes scroll on their own, so a tab opens at its top. In the one
  // column this element does not scroll and nothing moves.
  const boxes = useRef<HTMLDivElement>(null);
  const openTab = (next: PlaceTab) => {
    setTab(next);
    boxes.current?.scrollTo(0, 0);
  };
  const across = wide ? WIDE.across : undefined;
  return (
    // decision: Pato (2026-10-16) — the name header and the section strip
    // are both white (bg-card). The page wash shows in the content below.
    // pb-4 gives the last card breathing room above the parent's nav.
    // The host's More card is the last child of the column, not a sibling.
    <div className={cn("flex flex-col pb-4", wide && WIDE.contents)}>
      <ProfileSummary place={place} actions={actions} wide={wide} />
      <div className={cn("flex flex-col gap-3 px-4", wide && WIDE.contents)}>
        {/* PINNED (Pato, MESITA-3330: "the dark buttons must not be
            scrollable, those stuck at the top"): the Mesita row and the
            strip stick together to the top of the scroll container. */}
        <div className={cn(PLACE_STICKY_BLOCK_CLASS, wide && WIDE.contents)}>
          <div className={cn(PLACE_STICKY_ROW_CLASS, wide && WIDE.buttons)} data-profile-section="mesita">
            <MesitaActions place={place} actions={actions} />
          </div>
          <PlaceTabBar tab={tab} onChange={openTab} className={wide ? WIDE.tabs : undefined} />
        </div>
        <div
          ref={boxes}
          className={cn("flex flex-col gap-3", wide && WIDE.boxes, wide && tab === "place" && WIDE.columns)}
        >
          {tab === "place" && (
            <>
              {/* OVERVIEW'S ORDER (Pato, MESITA-2630): photos ·
                  presentation · location · hours · links · Families
                  (MESITA-2924) · tags. The
                  Created/Updated dates are admin's Metadata card, never
                  here (MESITA-2788). Popular times rides
                  with hours (it draws nothing while nothing writes it,
                  MESITA-2420). Location then Hours stacked, never side by
                  side (decision: Pato). Wide, they sit side by side
                  where two fit, in this same order (MESITA-8176). */}
              <MediaBox place={place} wide={wide} />
              <AboutBox text={place.long_description} className={across} />
              <LocationBox place={place} onOpenLink={actions?.onOpenLink} wide={wide} />
              <HoursBox place={place} />
              <PopularTimesBox place={place} className={across} />
              <LinksBox place={place} onOpenLink={actions?.onOpenLink} className={across} />
              <TagsBox place={place} />
              <StatsBox place={place} />
              {/* THE SCORE BOX, LAST IN OVERVIEW (MESITA-3319, MESITA-4508):
                  Proximity, Popularity, Premier, Final. Nothing on a payload
                  with no score. The host's More card follows the tab, so
                  this stays the bottom of Overview. */}
              <ScoreBox place={place} />
            </>
          )}
          {tab === "reviews" && (
            <GoogleReviewsBox place={place} onOpenLink={actions?.onOpenLink} />
          )}
          {tab === "products" && <SoonScreen />}
          {tab === "social" &&
            (actions?.renderSocial ? (
              actions.renderSocial()
            ) : (
              <PlaceEmptyScreen
                icon={Users}
                title={t("noActivityTitle")}
                line={t("noActivityLine")}
              />
            ))}
          {footer}
        </div>
      </div>
    </div>
  );
}
