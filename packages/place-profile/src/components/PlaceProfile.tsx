"use client";

import type React from "react";

import type { PlaceActions } from "../actions";
import type { PlaceDetail } from "../place-detail";
import { PlaceDetailBody } from "./PlaceDetailBody";
import { PlaceTopBar } from "./PlaceTopBar";
import { cn } from "../lib/cn";
import { WIDE } from "./place-detail/wide";

// The place screen: the top bar (PlaceTopBar), then the scrolling body.
// There is no pinned bar: the one action row (the heart, Reserve ·
// Directions, then Contact) sits in the profile summary. The guest web's
// place page (web-landing PlaceView) and the Business preview (web-business
// PlacePreview) render this. Omitted callbacks stay visible and do nothing.
// The More tile opens the host's menu of the place's actions (onMore).
// `wide` (the guest web, MESITA-8176) lays the same parts in two columns from
// lg (place-detail/wide.ts); every other host keeps the one column.
/** The screen's ground and its scroller; the skeleton wears both. */
export const PLACE_SCREEN_CLASS = "bg-background relative flex min-h-0 flex-1 flex-col overflow-hidden";
export const PLACE_SCROLLER_CLASS = "scrollbar-thin-dark min-h-0 flex-1 overflow-y-auto";

export function PlaceProfile({
  place,
  onBack,
  scrollLabel,
  actions,
  scrollRef,
  footer,
  foot,
  wide = false,
}: {
  place: PlaceDetail;
  onBack?: () => void;
  /** When set, the scroll region is in the tab order under this name. */
  scrollLabel?: string;
  actions?: PlaceActions;
  /** The scroller's ref, so a host can keep its offset across a Back. */
  scrollRef?: (el: HTMLDivElement | null) => void;
  /** A host's card, last in the place column. */
  footer?: React.ReactNode;
  /** A host's bar, pinned under the scroller; at the foot of the left column
   *  when wide. */
  foot?: React.ReactNode;
  /** Two columns from lg. */
  wide?: boolean;
}) {
  return (
    <div className={cn(PLACE_SCREEN_CLASS, wide && WIDE.root)} data-place-wide={wide || undefined}>
      <PlaceTopBar name={place.name} onBack={onBack} wide={wide} />
      <div
        ref={scrollRef}
        className={cn(PLACE_SCROLLER_CLASS, wide && WIDE.contents)}
        tabIndex={scrollLabel ? 0 : undefined}
        role={scrollLabel ? "region" : undefined}
        aria-label={scrollLabel}
      >
        <PlaceDetailBody
          place={place}
          actions={actions}
          footer={footer}
          wide={wide}
        />
      </div>
      {foot ? <div className={cn("shrink-0", wide && WIDE.foot)}>{foot}</div> : null}
    </div>
  );
}
