"use client";

import type React from "react";

import type { PlaceActions } from "../actions";
import type { PlaceDetail } from "../place-detail";
import { PlaceDetailBody } from "./PlaceDetailBody";
import { PlaceTopBar } from "./PlaceTopBar";

// The place screen: the top bar (PlaceTopBar), then the scrolling body.
// There is no pinned bar: the one action row (the heart, Reserve ·
// Directions, then Contact) sits in the profile summary. The guest web's
// place page (web-landing PlaceView) and the Business preview (web-business
// PlacePreview) render this. Omitted callbacks stay visible and do nothing.
// The three dots open the host's menu of the place's actions (onMore).
export function PlaceProfile({
  place,
  onBack,
  scrollLabel,
  actions,
  scrollRef,
  footer,
  hideMore = false,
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
  /** Hides the three dots: the host has no menu to open. */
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
          footer={footer}
        />
      </div>
    </div>
  );
}
