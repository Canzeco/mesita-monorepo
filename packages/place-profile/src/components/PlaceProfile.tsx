"use client";

import type React from "react";

import type { PlaceActions, PlaceCreatingView } from "../actions";
import type { PlaceDetail } from "../place-detail";
import { PlaceDetailBody } from "./PlaceDetailBody";
import { PlaceTopBar } from "./PlaceTopBar";

// Header, then the scrolling body. There is no pinned bar: the one action
// row (the heart, Reserve · Directions, then Contact) sits in the
// profile summary (MESITA-2321, reshaped MESITA-2618/2619). The consumer
// page and the Business preview (web-business PlacePreview) both render this. Omitted callbacks stay visible
// and do nothing.
//
// THE TOP BAR IS INSTAGRAM'S PROFILE BAR (PlaceTopBar, shared with the
// consumer's in-app slide-over since MESITA-2627) (Pato, MESITA-2619: "make the
// header look more instagramish, with the three dots and all that shit, i
// mean, the name"): a bare chevron, the name in bold sans at its left, and
// the three dots at the right edge. It replaced a bordered back square and
// a centred serif title.
//
// The three dots open the host's menu of the place's actions (onMore; Pato,
// MESITA-2692: "not only to report"). They reported alone (MESITA-2684) and
// shared before that, twice over with the Share tile (ProfileActions).
export function PlaceProfile({
  place,
  onBack,
  scrollLabel,
  actions,
  creating,
  scrollRef,
  footer,
  hideMore = false,
}: {
  place: PlaceDetail;
  onBack?: () => void;
  /** When set, the scroll region is in the tab order under this name. */
  scrollLabel?: string;
  actions?: PlaceActions;
  /** A Google-only profile being created (MESITA-2307). */
  creating?: PlaceCreatingView | null;
  /** The scroller's ref, so a host can keep its offset across a Back
   *  (MESITA-4379: the consumer's useKeptScroll). */
  scrollRef?: (el: HTMLDivElement | null) => void;
  /** The consumer's More card, last in the place column (MESITA-4508).
   *  The Business preview passes nothing. */
  footer?: React.ReactNode;
  /** Hides the three dots. The consumer's More rows are the menu. */
  hideMore?: boolean;
}) {
  return (
    <div className="bg-background relative flex min-h-0 flex-1 flex-col overflow-hidden">
      <PlaceTopBar
        name={place.name}
        onBack={onBack}
        onMore={hideMore ? undefined : actions?.onMore}
        moreHidden={hideMore}
      />
      <div
        ref={scrollRef}
        className="scrollbar-thin-dark min-h-0 flex-1 overflow-y-auto"
        tabIndex={scrollLabel ? 0 : undefined}
        role={scrollLabel ? "region" : undefined}
        aria-label={scrollLabel}
      >
        <PlaceDetailBody
          place={place}
          actions={actions}
          creating={creating}
          footer={footer}
        />
      </div>
    </div>
  );
}
