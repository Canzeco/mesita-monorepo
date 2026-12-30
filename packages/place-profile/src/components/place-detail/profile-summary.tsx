"use client";

import { useLiveOpenState } from "./ten-minute-clock";
import { usePlaceProfileT } from "../../i18n";
import { Banknote, Clock, CreditCard, MapPin, Navigation, Star, Tag, UserStar, Users } from "lucide-react";

import type { PlaceActions } from "../../actions";
import type { PlaceDetail } from "../../place-detail";
import { cn } from "../../lib/cn";
import { prepayPct } from "../../lib/mesita-row";
import { formatPlacePriceChip } from "../../lib/place-price";
import { formatDistanceKm } from "../../lib/format";
import { toAmPm } from "../../lib/place-time";
import { isPremierPlace, PREMIER_TAG } from "../../premier";
import { PremierRosette } from "../PremierBadge";

import { profileChannelStats } from "./channel-stats";
import { channelStatIcon } from "./channel-stat-icons";
import { ProfileActions } from "./ProfileActions";
import { WIDE } from "./wide";
import {
  ProfileFact,
  ProfilePhoto,
  ProfileStat,
} from "./profile-summary-parts";

// ── 1. Profile summary (IG photo+stats + swipe-style tags) ───────────────

// THE BAND'S LAYOUT IS WRITTEN ONCE (Pato, MESITA-2701: "the placeholders
// must be similar to the page you are loading, like the sizes"): the band,
// the photo-and-counts row, the counts' grid and the facts row are read here
// and by ProfileSummarySkeleton.

/** The white band: p-4, 16px between its groups. */
// No hairline under the band: the sticky block with the
// Mesita row and the strip follows it on the same white, 8px under the tiles.
export const PROFILE_SUMMARY_BAND_CLASS =
  "bg-card flex flex-col gap-4 p-4 pb-2";
/** The photo, then the three counts, 12px apart. */
export const PROFILE_IDENTITY_ROW_CLASS = "flex items-center gap-3";
/** The three counts: equal columns, 8px apart. */
export const PROFILE_STATS_GRID_CLASS = "grid min-w-0 flex-1 grid-cols-3 gap-2";
/** The facts: outlined boxes, 8px apart, wrapping. */
export const PROFILE_FACTS_ROW_CLASS = "flex flex-wrap items-center gap-2";

/** PINK, DARK WORDS (Pato, 2026-12-22, MESITA-7659): the cards' Premier pill,
 *  one line; it was gold (MESITA-5095). */
function PremierFact({ className }: { className?: string }) {
  return (
    <ProfileFact data-profile-premier className={cn("border-ds-tint bg-ds-tint text-ds-on-tint whitespace-nowrap", className)}>
      <PremierRosette decorative className="h-4 w-4" fill="var(--ds-ink)" check="var(--ds-paper)" />
      {PREMIER_TAG}
    </ProfileFact>
  );
}

export function ProfileSummary({
  place,
  actions,
  wide = false,
}: {
  place: PlaceDetail;
  actions?: PlaceActions;
  /** Two columns from lg (wide.ts): the band dissolves, the name's tags stand
   *  under it, and the three counts are not drawn. */
  wide?: boolean;
  /** Social v1's line (MESITA-2442): who saved or saw, where
   *  Instagram shows "Followed by". */
}) {
  // decision: Pato — name in header; photo · Google · IG · Facebook; then
  // the facts row: category · price · hours · zone · distance (MESITA-2629).
  // decision: Pato (2026-10-16) — normal buttons in this header, in order:
  // one action row: the heart, Reserve · Directions, then Contact
  // (MESITA-2321, reshaped MESITA-2618/2619/2623; no pinned bar).
  // Save is not an action button and is not Soon.
  // decision: Pato (2026-10-18, MESITA-2334) — the trio shows on every tab,
  // Reviews included; the header never changes between tabs.
  // decision: Pato (live, 2026-08-03) — the stat trio is the three OUTSIDE
  // channels: Google · Instagram · Facebook, laid out like an Instagram
  // profile's posts · followers · following.
  // decision: Pato (live, 2026-10-16) — a zero stays visible. No number
  // shows "-" (MESITA-2647: "don't say not connected and no count … just
  // say -"). The icon stays either way; the cell is never blank.
  const stats = profileChannelStats(place);
  const priceLabel =
    formatPlacePriceChip({
      priceRange: place.price_range,
      priceLevel: place.price_level,
      currency: place.currency,
    }) ?? null;
  // Open or Closed, and until when (Pato, MESITA-3246: "open or closed and until
  // x am or pm"). The cards keep the bare word (MESITA-3229). Unknown hours draw
  // nothing; a state with no next time is the bare word.
  const live = useLiveOpenState(place);
  const t = usePlaceProfileT();
  const untilAt = live.open_now ? live.closes_at : live.opens_at;
  // In the guest's language, the phone's words (MESITA-6456).
  const stateValue =
    live.open_now === null || live.open_now === undefined
      ? null
      : untilAt
        ? t(live.open_now ? "stateOpenUntil" : "stateClosedUntil", { time: toAmPm(untilAt) })
        : t(live.open_now ? "stateOpen" : "stateClosed");
  const isOpen = live.open_now === true;
  // GOOGLE'S STARS ARE A FACT (Pato 2026-12-18, MESITA-7398; it reverses
  // MESITA-6801): the rating alone, the review count is at the top.
  const rating = place.google.rating;
  const premier = isPremierPlace(place);
  // A Partner sells a voucher with a bonus here, the Guide's own rule.
  const partner = prepayPct(place) > 0;

  return (
    // Full-bleed white band under the top chrome so the summary reads as
    // the page header. The section strip below is the same white surface.
    // ONE WHITE BAND, NO DIVIDING LINES (Pato, MESITA-2633: "remove the
    // lines dividing the profile. it looks like shit"; MESITA-2632's
    // hairline sections lived one night). Three groups: photo + the three
    // counts, the facts (outlined boxes), then the two
    // action rows; 16px around the band and between groups, 8px between
    // items. Only buttons wear a fill (MESITA-2623).
    <section className={cn(PROFILE_SUMMARY_BAND_CLASS, wide && WIDE.contents)}>
      <div className={cn(PROFILE_IDENTITY_ROW_CLASS, wide && WIDE.contents)} data-profile-section="identity">
        <ProfilePhoto place={place} className={wide ? WIDE.photo : undefined} />
        {/* PREMIER AND PARTNER UNDER THE NAME, wide only (Pato, 2026-12-30,
            MESITA-8176); the one column keeps Premier among the facts. */}
        {wide && (premier || partner) ? (
          <ul className={WIDE.tags} aria-label={t("wordKindOfPlace")} data-profile-tags>
            {premier ? <PremierFact /> : null}
            {partner ? (
              <ProfileFact
                icon={CreditCard}
                iconClassName="text-ds-status-green-ink"
                className="border-ds-status-green bg-ds-status-green text-ds-status-green-ink"
                data-profile-partner
              >
                {t("wordPartner")}
              </ProfileFact>
            ) : null}
          </ul>
        ) : null}
        <div className={cn(PROFILE_STATS_GRID_CLASS, wide && WIDE.narrowOnly)}>
          {stats.map((stat) => (
            <ProfileStat
              key={stat.key}
              value={stat.value}
              detail={stat.detail}
              label={stat.label}
              icon={channelStatIcon(stat)}
              unitIcon={stat.key === "google" ? UserStar : Users}
              unit={stat.key === "google" ? "reviews" : "followers"}
              mention={stat.mention}
              spokenValue={stat.spoken}
              name={stat.name}
            />
          ))}
        </div>
      </div>

      {/* THE FACTS ROW (Pato, MESITA-2629: "change the background of the
          tags/general data of the place because it looks like a button. the
          stuff at the top must include google category, price, hour, zone,
          distance"). Plain text, each fact behind a small muted icon, no
          fill and no pill: on this screen only buttons and the discount
          wear a fill (Pato, MESITA-3229). In this
          order: Google's category (the place's Google primary type) · price ·
          stars · hours · zone · distance; a missing fact draws nothing, never a
          "- km" (MESITA-2315). No work-in-flight fact: a place guests
          can open is already built (MESITA-6926). */}
      <div className={cn("flex flex-col gap-3", wide && WIDE.facts)} data-profile-section="facts">
      <ul
        className={PROFILE_FACTS_ROW_CLASS}
        aria-label={t("wordAboutThisPlace")}
        data-profile-facts
      >
        {/* PREMIER LEADS THE CATEGORY (Pato, 2026-11-26, MESITA-5019):
            the first tag before the category. The word is Premier (MESITA-7229, was Promoted), with
            the red seal and no level (MESITA-3420). */}
        {premier ? <PremierFact className={wide ? WIDE.narrowOnly : undefined} /> : null}
        {place.category && (
          // The category's own emoji, Tag only when it has none (MESITA-2813).
          <ProfileFact icon={Tag} emoji={place.category_emoji}>
            {place.category}
          </ProfileFact>
        )}
        {priceLabel && (
          <ProfileFact icon={Banknote} iconClassName="text-ds-positive">
            {priceLabel}
          </ProfileFact>
        )}
        {rating != null && (
          <ProfileFact icon={Star} iconClassName="fill-ds-star text-ds-star" data-profile-rating>
            <span aria-hidden>{rating.toFixed(1)}</span>
            <span className="sr-only">{rating.toFixed(1)}{" "}{t("wordStarsOnGoogle")}</span>
          </ProfileFact>
        )}
        {stateValue && (
          <ProfileFact
            icon={Clock}
            strong={isOpen}
            iconClassName={live.open_now === false ? "text-ds-danger" : isOpen ? "text-ds-positive" : undefined}
          >
            {stateValue}
          </ProfileFact>
        )}
        {place.zone && (
          <ProfileFact icon={MapPin} iconClassName="text-ds-tint">
            <span className="max-w-[180px] truncate">{place.zone}</span>
          </ProfileFact>
        )}
        {place.distance_km != null && place.distance_km > 0 && (
          <ProfileFact icon={Navigation} iconClassName="text-ds-muted">
            {formatDistanceKm(place.distance_km)}
          </ProfileFact>
        )}
      </ul>

      </div>

      <div className={wide ? WIDE.tiles : undefined} data-profile-section="actions">
        <ProfileActions place={place} actions={actions} />
      </div>
    </section>
  );
}
