"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { isPremierPlace, SizedImage, type OfferInput } from "@mesita/place-profile";
import type { Place } from "@/lib/api/places";
import { placeHref } from "@/lib/place-route";
import {
  cardPhoto,
  isGoogleOnlyPlace,
  placePlaceholder,
} from "@/lib/place-placeholder";
import { cn } from "@/lib/utils";
import { placeOffersPath, placeReservePath } from "@/lib/consumer-route-contract";
import type { LiveTable } from "@/lib/use-live-reservations";
import { CardActions } from "@/components/consumer/place-card";
import { CardPrepayBox, cardOfferBoxes, PlaceBannerRow, PremierPill, listCardReservable } from "@/components/consumer/offer-button";
import { ROW_INFO, ROW_PAIR, ROW_PHOTO } from "./place-grid-classes";
import { PlaceFactsLines } from "./place-facts";
import { ordinal } from "@/lib/catalog-modes";
import { notePremierAd } from "@/lib/premier-ads";
import { PremierAdBeacon } from "@/components/consumer/PremierAdBeacon";
import { HomeLikesBar } from "./HomeLikesBar";

/** Four significant digits (MESITA-4450: Popularity runs into the tens,
 *  Proximity can sit under 0.01); under 0.0001 in scientific form so a
 *  tiny value never reads 0. Anything missing reads "n/a". */
function scoreNumber(n: number | null | undefined): string {
  if (typeof n !== "number" || !Number.isFinite(n)) return "n/a";
  if (n === 0) return "0";
  if (Math.abs(n) < 1e-4) return n.toExponential(2);
  return String(Number(n.toPrecision(4)));
}

/**
 * TEMPORARY (Pato, MESITA-4449: "Display score on top of image to see how
 * much of each hyperparams"): the server's score parts on the photo, so the
 * Discovery knobs can be judged on a phone. Every number is `place.area`
 * (MESITA-2379); nothing is computed here. Final is the EF's
 * Proximity × Popularity × Premier boost, read with the row's lane recipe
 * (MESITA-4454, H1): Premier is premierFactor ^ PremierExp, so ×1 on every
 * organic row. The top line is the place's merged rank before the first
 * page's shuffle and its shown position ("#3 → 1st"), and "Ad" on an
 * ad-slot row. The Lane line names the place's lane (MESITA-4465, Pato:
 * "mention the lane too, if organic or inorganic"): Inorganic in an
 * inorganic slot, the Family lane's name on a family chip (MESITA-4517),
 * Organic otherwise. Google and Foursquare (raw score, then its
 * multiplier; "—" when missing) are Popularity's two halves (MESITA-4517).
 * No `area`, no label. Discovery's Score overlay switch (MESITA-4757,
 * `general.showScores`) turns it off without a deploy.
 * TO REMOVE: delete this, its one use and the `showScores` prop.
 */
/** A lane key's name on the tag (MESITA-4517; seven lanes since
 *  MESITA-5202). */
const LANE_NAMES: Record<string, string> = {
  nearby: "Nearby",
  popular: "Popular",
  nearbyPremier: "Near Inorganic",
  popularPremier: "Pop Inorganic",
  map: "Map",
  mapPremier: "Map Inorganic",
  premier: "Premier",
};

function ScoreLabel({
  area,
  ad,
  lane,
  rank,
}: {
  area: Place["area"];
  ad: boolean;
  lane?: string;
  rank?: { pre: number | null; shown: number } | null;
}) {
  if (!area) return null;
  const head = rank
    ? rank.pre !== null
      ? `#${rank.pre} → ${ordinal(rank.shown)}`
      : ordinal(rank.shown)
    : null;
  const rows: Array<[string, string]> = [
    ["Lane", (lane && LANE_NAMES[lane]) || (ad ? "Inorganic" : "Organic")],
    // Popularity = Google × the Foursquare boost (MESITA-4515, MESITA-4517).
    // The row shows only our boost, not Foursquare's raw 0–1 score (Pato,
    // MESITA-4692: "show boost implicit").
    ...(area.google !== undefined ? [["Google", scoreNumber(area.google)] as [string, string]] : []),
    ...(area.foursquare
      ? [["Foursquare", `×${scoreNumber(area.foursquare.boost)}`] as [string, string]]
      : []),
    ["Popularity", scoreNumber(area.signals.popularity)],
    ["Proximity", scoreNumber(area.signals.proximity)],
    ["Premier", `×${scoreNumber(area.premierBoost ?? area.selectedFactor ?? 1)}`],
    // Timing (MESITA-5253): x, how usable over the next 10 hours, then ×.
    ...(area.timing !== undefined
      ? [
          ["Usable", scoreNumber(area.timingX)] as [string, string],
          ["Timing", `×${scoreNumber(area.timing)}`] as [string, string],
        ]
      : []),
    // Peak (MESITA-5287): x, how close to the busy hours, then ×.
    ...(area.peak !== undefined
      ? [
          ["Busy", scoreNumber(area.peakX)] as [string, string],
          ["Peak", `×${scoreNumber(area.peak)}`] as [string, string],
        ]
      : []),
    ["Final", scoreNumber(area.final)],
  ];
  return (
    <dl
      className="pointer-events-none absolute top-2 right-2 grid grid-cols-[auto_auto] gap-x-2 rounded-md bg-black/70 px-2 py-1 type-label font-mono leading-tight text-white tabular-nums"
      aria-label="Score breakdown (temporary)"
      data-score-label
    >
      {head || ad ? (
        <div className="contents font-bold">
          <dt>{ad ? "Ad" : ""}</dt>
          <dd className="text-right">{head ?? ""}</dd>
        </div>
      ) : null}
      {rows.map(([k, v]) => (
        <div key={k} className={cn("contents", k === "Final" && "font-bold")}>
          <dt>{k}</dt>
          <dd className="text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * One place in Places 3.0 (Pato, MESITA-3662: "image at the left and
 * information at the right, two squares, information with buttons"):
 *
 *   ┌─────────┐ ┌────────────────┐
 *   │  photo  │ │ Name            │   16px, up to two lines
 *   │         │ │ [ Premier     ] │   blue, the width of Reserve (MESITA-5046)
 *   │         │ │ $ · Tacos       │   ink only (MESITA-5041)
 *   │         │ │ ★ 4.7 · 0.4 km  │
 *   │         │ │ ◷ Open · until 3│
 *   │         │ │[Welcome +100%]  │   every offer as a chip (MESITA-4207)
 *   │         │ │[Small +10%] …   │
 *   └─────────┘ │[♡ Save][Share]  │
 *               └────────────────┘
 *
 * The photo square and the text open the place; Save and Share are the
 * shared CardActions (a Google-only place gets Generate Profile instead), so
 * a tap on them never navigates. THE PHOTO STAYS CLEAN (Pato, MESITA-3664:
 * "remove the offer icon from the image. keep the image clean.
 * you have a lot of space at the right. fucking use it"): the offers are the
 * offer chips in the info square, just above Save · Share, one per voucher
 * this guest can buy (MESITA-4207; the rotating OfferButton from MESITA-3665
 * before); a chip opens the place's Offers with that voucher ticked.
 */
export function PlaceRowCard({
  place,
  saved,
  onToggle,
  onShare,
  onOpen,
  onOpenGoogle,
  table = null,
  ad = false,
  rank = null,
  showScores = true,
  likesBar = false,
}: {
  /** Home's ranked rows only (MESITA-5226): the white like bar when the
   *  card has no Prepay and no Reserve. Saved rows pass false. */
  likesBar?: boolean;
  place: Place;
  /** The row sits in an ad slot (MESITA-4454, H4): its id is in the rank's
   *  `adIds`. A Premier place in an organic slot passes false and wears its
   *  seal only. The place link carries no ad context (M7). */
  ad?: boolean;
  /** The temporary score label's "#3 → 1st" (H1): the merged rank before
   *  the shuffle (null past the first page) and the shown position. */
  rank?: { pre: number | null; shown: number } | null;
  /** Discovery's Score overlay switch (MESITA-4757): false hides the
   *  temporary score label. */
  showScores?: boolean;
  /** The guest's live table here, if any (MESITA-4453). */
  table?: LiveTable | null;
  saved: boolean;
  onToggle: () => void;
  onShare: () => void;
  /** Any open of the card, for analytics. */
  onOpen?: () => void;
  /** The explicit open for a Google-only card (get-or-create, then route). */
  onOpenGoogle?: () => void;
}) {
  const photo = cardPhoto(place);
  const placeholder = placePlaceholder(place);
  const google = isGoogleOnlyPlace(place);
  const reservable = !google && listCardReservable(place);
  const offersOf = google || !place.offers ? null : ({ ...place.offers, vouchers_on_sale: place.vouchers_on_sale } as OfferInput);
  const prepay = !google && cardOfferBoxes(offersOf).length > 0;
  // TWO SLOTS, THE EMPTY ONE IS SOCIAL PROOF (Pato, 2026-11-30, MESITA-5248:
  // "there is only space for 2 buttons. but in the case 1 button is left, you
  // can use social proof, a gray button … last three persons that liked"):
  // Prepay (green) and Reserve/Booked (red) each own a slot; when either is
  // missing, the grey "like this" bar takes it, if someone liked the place.
  // MESITA-5226 showed it only when both were missing.
  const reserveSlot = reservable || !!table;
  const likes =
    likesBar && !google && !(prepay && reserveSlot) && place.likes && place.likes.total > 0 && place.likes.faces.length > 0
      ? place.likes
      : null;

  const openCard = () => {
    if (ad) notePremierAd(place.id, "tap");
    onOpen?.();
  };
  const open = (children: ReactNode, className: string, label?: string) =>
    google ? (
      <button
        type="button"
        onClick={() => {
          openCard();
          onOpenGoogle?.();
        }}
        aria-label={label}
        className={className}
      >
        {children}
      </button>
    ) : (
      <Link
        href={placeHref(place.slug || place.id)}
        onClick={openCard}
        aria-label={label}
        className={className}
      >
        {children}
      </Link>
    );

  const focus = "focus-visible:ring-primary outline-none focus-visible:ring-2";

  return (
    <li className={cn(ROW_PAIR, "relative")} data-row-card>
      <PremierAdBeacon placeId={place.id} ad={ad} />
      {open(
        <>
          {/* The square lives here, in the flow, so the row is at least
              this tall. The info side can be taller (MESITA-5024); this
              cell stretches with it and the picture still covers it. */}
          <span aria-hidden className="block aspect-square w-full" />
          {photo ? (
            <SizedImage
              src={photo}
              size="card"
              alt=""
              fill
              sizes="(max-width: 640px) 50vw, 240px"
              className="object-cover object-center"
            />
          ) : (
            <div
              className="text-muted-foreground absolute inset-0 flex items-center justify-center"
              data-placeholder={placeholder.kind}
            >
              <span
                className={cn(
                  "leading-none select-none",
                  placeholder.kind === "emoji"
                    ? "text-4xl"
                    : "text-2xl font-bold tracking-tight",
                )}
                aria-hidden
              >
                {placeholder.kind === "emoji"
                  ? placeholder.emoji
                  : placeholder.text}
              </span>
            </div>
          )}
          {isPremierPlace(place) ? <PremierPill placement="top" /> : null}
          {/* THE PHOTO KEEPS PREMIER ONLY (Pato, 2026-11-29, MESITA-5164:
              "don't display current balance … leave premier on image"): no
              Credits box, and Prepay moved to the info side over Reserve. */}
          {showScores ? (
            <ScoreLabel area={place.area} ad={ad} lane={place.lane} rank={rank} />
          ) : null}
        </>,
        cn(ROW_PHOTO, "block", focus),
        `Open ${place.name}`,
      )}

      <div className={ROW_INFO}>
        {/* THE WHOLE SQUARE OPENS THE PROFILE (Pato, MESITA-3797: "all this
            box must be clickable … there is a dead spot between name and
            buttons"): the name's link stretches over the square (after:
            inset-0); the offer and Save · Share sit above it on their own. */}
        {open(
          <>
            {/* BIGGER (Pato, MESITA-4418: "make the fucking text bigger"):
                the name at 16px over one fact per line at 14px. */}
            <p className="line-clamp-2 text-base leading-snug font-semibold tracking-tight">
              {place.name}
            </p>
            <PlaceFactsLines place={place} />
          </>,
          cn(
            "flex min-w-0 flex-col gap-0.5 rounded-lg text-left after:absolute after:inset-0 after:rounded-r-2xl after:content-['']",
            focus,
          ),
        )}
        {/* ONE BUTTON GRID (Pato, MESITA-3665: "fix the spacing between the
            boxes buttons, like keep an ordered grid"): the offer line and
            Save · Share share one block pinned to the square's bottom, 8px
            apart both ways, the gap Save and Share already keep. */}
        {/* NO DEAD GAPS (autoplan design review, MESITA-4207): the block lets
            taps between chips through to the name's stretched link (the dead
            spot MESITA-3797 removed); only the chips and Save · Share catch them. */}
        <div className="pointer-events-none relative z-10 mt-auto flex shrink-0 flex-col gap-2">
          {/* PREPAY OVER RESERVE (Pato, 2026-11-29, MESITA-5164: "on top of
              reserve put the prepay green button"): the green box, Reserve's
              width and height, then Reserve the full row (MESITA-5153).
              A TAP OPENS OFFERS at Prepay (Pato, 2026-11-29, MESITA-5165:
              "match phone"). Without either, Save · Share moves up. Premier
              is on the photo (MESITA-5059). */}
          {/* The likes bar sits in whichever slot is empty: Prepay's (top)
              when there is no Prepay, else Reserve's (under Prepay). */}
          {likes && !prepay ? <HomeLikesBar likes={likes} /> : null}
          {!prepay ? null : (
            <Link
              href={placeOffersPath(place.slug || place.id, "prepayment")}
              onClick={openCard}
              className="focus-visible:ring-primary pointer-events-auto block rounded-lg outline-none focus-visible:ring-2"
            >
              <CardPrepayBox offers={offersOf} />
            </Link>
          )}
          {likes && prepay ? <HomeLikesBar likes={likes} /> : null}
          <PlaceBannerRow
            name={place.name}
            placeId={place.id}
            halves
            offers={null}
            hours={place.hours}
            timezone={place.timezone}
            reservable={reservable}
            reserveLabel={table && !google ? (table.confirmed ? "Booked" : "Booking") : undefined}
            reserveDetail={table?.when}
            reserveHref={placeReservePath(place.slug || place.id)}
            offerHref={placeHref(place.slug || place.id)}
            className="pointer-events-auto gap-2"
          />
          <div className="pointer-events-auto">
          <CardActions
            // LIGHT GREY AGAIN (Pato, 2026-11-30, MESITA-5259: "not dark dark
            // but gray, kinda the gray light"): CardActions' own grey; the
            // white-with-hairline of MESITA-4432 is gone.
            name={place.name}
            saved={saved}
            onSave={onToggle}
            onShare={onShare}
            onGenerate={
              google
                ? () => {
                    onOpen?.();
                    onOpenGoogle?.();
                  }
                : undefined
            }
          />
          </div>
        </div>
      </div>
    </li>
  );
}
