"use client";

import { PushLink } from "@/components/consumer/nav/PushLink";
import { useState } from "react";
import { BadgePercent, CalendarCheck, Plus } from "lucide-react";

import {
  OfferTrack,
  PremierRosette,
  offerSlides as slidesFor,
  offersLabel,
  useOfferSlide,
  type OfferInput,
  type OfferSlide,
} from "@mesita/place-profile";
import { prepayPreviewPct, previewVoucherOf, VOUCHER_TONE } from "@mesita/place-profile/lib/offers";
import type { Place } from "@/lib/api/places";
import { trackEvent } from "@/lib/analytics/track";
import { useLazyBrowserSupabase } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";
import { CARD_BUTTON_BOX } from "@/components/consumer/place-card";

// THE SLIDES, THE BEAT AND THE TRACK LIVE IN packages/place-profile
// (offer-slides.tsx, MESITA-4151): the place screen's Offers tile reads the
// same ones, so Home, Search and the place never say different offers.
export type { OfferSlide };

/** The place's slides from its list row (MESITA-3467); none = no button. */
export function offerSlides(place: Pick<Place, "offers">): OfferSlide[] {
  return slidesFor(place.offers);
}

const OFFER_BOX =
  "relative flex w-full items-center justify-center px-2.5 font-sans text-xs font-semibold transition-colors duration-300";

/** ONE SWITCHING BOX (Pato, 2026-11-17, MESITA-4219: "this boxes looks like
 *  shit, return to the switching boxes"): every offer this guest can buy here
 *  in one box the height of Save · Share, Offers · Welcome, each
 *  in its colour with its "N% Bonus" pill, on the shared 2s beat. A TAP OPENS
 *  THE PLACE (Pato, 2026-11-19, MESITA-4455: "don't redirect directly to the
 *  offers page. direct to the place profile, and then i need to click
 *  offers"); Offers is the profile's own tile. Before that a tap opened
 *  the place's Offers page, never one offer's sheet (MESITA-4358, Pato: "just
 *  redirect to the offers, wherever I click it"; `?voucher=` before). Held only
 *  while a finger is down (MESITA-4217). MESITA-4207's chip list before. */
export function OfferButton({
  href,
  name,
  slides,
  placeId,
  className,
}: {
  href: string;
  name: string;
  slides: OfferSlide[];
  /** The place id, so a tap can say which voucher was showing (MESITA-4209). */
  placeId?: string;
  className?: string;
}) {
  const live = useOfferSlide(slides);
  const [held, setHeld] = useState<number | null>(null);
  const getSupabase = useLazyBrowserSupabase();
  if (slides.length === 0) return null;
  const index = held ?? live.index;
  const slide = slides[index];
  const hold = () => setHeld((h) => h ?? live.index);
  const release = () => setHeld(null);
  return (
    <PushLink
      href={href}
      aria-label={offersLabel(name, slides)}
      onClick={() => {
        release();
        const voucher = slide.voucher ?? slide.key;
        if (placeId && voucher) {
          trackEvent(getSupabase(), "offer_chip_tap", {
            place_id: placeId,
            voucher,
          });
        }
      }}
      onPointerDown={hold}
      onPointerCancel={release}
      onPointerLeave={release}
      className={cn(
        CARD_BUTTON_BOX,
        OFFER_BOX,
        slide.tone,
        "focus-visible:ring-primary pointer-events-auto outline-none focus-visible:ring-2",
        "transition after:absolute after:inset-x-0 after:-inset-y-1.5 hover:opacity-90 active:scale-[0.99]",
        className,
      )}
      data-tile-bonus
    >
      <OfferTrack
        slides={slides}
        index={index}
        previous={held === null ? live.previous : null}
        short
      />
    </PushLink>
  );
}

/** A card offer's percent: a small black box, white type, 3px inside
 *  (MESITA-5128). Home's photo and Search's band draw the same one
 *  (MESITA-5131). A PLUS ICON BEFORE THE BONUS (Pato, 2026-11-28,
 *  MESITA-5153: "add + icon before bonus, if not enough space, make letter a
 *  bit smaller and remove space between word prepay and bonus"): the plus
 *  sits inside the box, 1px before the number; the word is not iconed. */
function PercentBox({ pct, invert = false }: { pct: number; invert?: boolean }) {
  return (
    <span
      className={cn("inline-flex items-center gap-px rounded px-[3px] py-0.5 leading-none tabular-nums", invert ? "bg-white text-neutral-950" : "bg-neutral-950 text-white")}
      data-card-percent
    >
      <Plus className="h-2.5 w-2.5 shrink-0" strokeWidth={3.5} aria-hidden />
      {/* THE PERCENT ALONE (Pato, 2026-11-29, MESITA-5177: "just mention
          prepay and the percentage +x% without the word bonus"); "N% Bonus"
          from MESITA-5158 before. */}
      {pct}%
    </span>
  );
}

/** ONE SOURCE FOR A CARD'S OFFER (MESITA-5129): Home's button row and
 *  Search's band read the same words, numbers and colours. "Prepay N%", N
 *  the bonus of ONE voucher, the first this guest can buy here in the order
 *  Welcome → Medium → Small → Big (the server's `sell` is per viewer: a used
 *  Welcome or a place over its cap is not in it), only while vouchers are on
 *  sale (MESITA-5134). CASHBACK OFF (Pato, 2026-11-28, MESITA-5145): no Pay
 *  box on any card. `voucher` is what a tap reports (offer_chip_tap). */
/** `words` is the whole label (Search's band, the spoken label); `word` and
 *  `pct` are its two halves, for the percent box (MESITA-5128).
 *  "BUY CREDITS" ON THE CARD (Pato, 2026-12-04, MESITA-5539, Genesis B7:
 *  "the green button on Home place cards still says Prepay. Change it to
 *  Buy Credits"): the word and the spoken label, the same in every language
 *  (Genesis L2). "Prepay" under MESITA-5224 before. The key stays `prepay`:
 *  it names the cell for the tests, no guest reads it. */
const CARD_OFFER_WORD = "Buy Credits";
type CardOfferBox = { key: "prepay"; words: string; word: string; pct: number; tone: string; voucher: string };
export function cardOfferBoxes(offers: OfferInput | null | undefined): CardOfferBox[] {
  if (!offers) return [];
  const lead = previewVoucherOf(offers);
  const prepay = prepayPreviewPct(offers);
  return lead && prepay > 0
    ? [{ key: "prepay", words: `${CARD_OFFER_WORD} +${prepay}%`, word: CARD_OFFER_WORD, pct: prepay, tone: VOUCHER_TONE.voucher_1000, voucher: lead }]
    : [];
}

/** HOME'S PREPAY ON THE PHOTO (Pato, 2026-11-28, MESITA-5153: "make reserve
 *  full length and move prepay where credits is"): the green Prepay box at
 *  the photo's bottom, Reserve's size, Credits stacked above it when the
 *  guest holds any. A label, not a link, like Credits: the photo is already
 *  the link to the same place screen, and a link cannot sit inside a link. */
export function CardPrepayBox({ offers, className }: { offers: OfferInput | null | undefined; className?: string }) {
  const b = cardOfferBoxes(offers)[0];
  if (!b) return null;
  return (
    <span
      className={cn(CARD_BUTTON_BOX, BANNER_CELL, "pointer-events-none gap-0.5", b.tone, className)}
      aria-label={b.words}
      data-card-offer={b.key}
    >
      {b.word}
      <PercentBox pct={b.pct} />
    </span>
  );
}

/** A list card may show Reserve (MESITA-5021). The switch has to be on and
 *  the row has to carry a phone: with neither, the call cannot be placed, and
 *  a missing flag is not a yes. The Reservations phone stays off this payload;
 *  the place screen's own `reservable` still sees it. */
export function listCardReservable(place: {
  reservations_enabled?: boolean | null;
  phone?: string | null;
}): boolean {
  return place.reservations_enabled === true && (place.phone ?? "").trim() !== "";
}

/** THE BANNER (Pato, 2026-11-26, MESITA-5010; STILL SINCE MESITA-5015:
 *  "when seeing shit in home, don't move banenrs / just red say icon reserve
 *  / and green say icon discounts / use icons"; then "discounts in green").
 *  Nothing moves. Home passes no offers: one red Reserve, the full width
 *  (MESITA-5091), or nothing. Search's map card: Premier · Reserve, then
 *  THE OFFERS IN HOME'S WORDS (Pato, 2026-11-28, MESITA-5129, asked if
 *  Search should say Prepay X% / Pay Y% like Home: "Yes, match Home"):
 *  purple "Prepay X%" and green "Pay Y%" (cardOfferBoxes), each its own
 *  cell, no icon. One green "Cashback X%" cell before (MESITA-5103, 5119),
 *  "Offers" before that (MESITA-5078). The cells share the row in equal
 *  parts where their words fit, and never clip them.
 *  THE PERCENT IN A BLACK BOX, AS ON HOME (Pato, 2026-11-28, MESITA-5131,
 *  asked if Search's percent should sit in a black box too: "Yes, match
 *  Home"): the same PercentBox, 2px after the word. Measured at 360px with
 *  all four cells and "Prepay 60%" + "Pay 10%": about 8px spare with 3px
 *  inside each cell (BANNER_CELL), none with 6px.
 *  Reserve opens Reserve; an offer cell opens the place (MESITA-4455). A live
 *  table says its catalog status (Pending, Calling, Confirmed), in the red button
 *  (MESITA-5014).
 *  ALL BLACK ON THE MAP (Pato, 2026-11-28, MESITA-5141: "in the map keep all
 *  the colors of the banners black, to avoid confusions. all black, reserve
 *  prepay, pay"): `mono` paints Reserve, Prepay and Pay black with white
 *  type, a white hairline between cells, each percent in a white box, so no
 *  cell reads as a pin's colour. Premier keeps its gold seal. Home keeps
 *  its red Reserve. */
// HOME: RESERVE AND PREPAY IN ONE ROW (Pato, 2026-11-28, MESITA-5145: "premier
// is okey at top left … ((Icon)Reserve) Prepay(30%) … put reserve and prepay
// in the same line"): `halves` gives Home's row two equal halves 8px apart,
// red Reserve with its calendar and green "Prepay N%" with no icon; either
// alone takes the full row. Reverses "Reserve alone takes the row"
// (MESITA-5091). SEARCH'S BAND (MESITA-5145: "only mention Premier, Reserve,
// Prepay. reserve and prepay must be black in this view"): Premier gold,
// Reserve and Prepay black (`mono`), no Pay cell. A named exception to
// "the same mark everywhere". PREPAY'S PLUS (Pato, 2026-11-28, MESITA-5153:
// "add + icon before bonus"): a plus icon inside the percent box, the word
// 2px from the box; Home and Search alike.
export function PlaceBannerRow({
  name,
  placeId,
  offers,
  reserveHref,
  offerHref,
  reservable,
  reserveLabel,
  reserveStatus,
  reserveDetail,
  premier = false,
  className,
  cellClassName,
  mono = false,
  halves = false,
  bare = false,
}: {
  /** Home's row: equal halves (MESITA-5145). */
  halves?: boolean;
  /** Home's and Search's cards: the offer cell says its word only, with
   *  the Pay page's discounts mark, no "+N%" box (Pato, 2026-11-30,
   *  MESITA-5348: "just the word reserve and the word prepay … add the
   *  discounts logo … both for Home and Search").
   *  TWO CELLS, NO MARKS (MESITA-5539): "Buy Credits" with its mark is
   *  86px wide and a half of Home's row is 77px on a 375px phone (86px on
   *  Search's card), so it cannot keep the mark beside Reserve. When the
   *  two share the row both are their word alone, Reserve's calendar
   *  included, so one never has a mark the other lacks; a cell alone on
   *  the row keeps its mark. */
  bare?: boolean;
  name: string;
  placeId?: string;
  /** Black cells, white type (Search's map card, MESITA-5141). */
  mono?: boolean;
  /** The place's offers, for the Prepay cell; absent = none. */
  offers?: OfferInput | null;
  /** A gold Premier segment first (Pato, 2026-11-27, MESITA-5094). Search's
   *  map card only; Home keeps Premier on its photo. A label: a tap opens
   *  nothing. */
  premier?: boolean;
  /** Read by the place screen's times; the still card does not need them. */
  hours?: unknown;
  timezone?: string | null;
  reserveHref: string;
  offerHref: string;
  reservable: boolean;
  /** A live table: the reserve button says this instead of Reserve. */
  reserveLabel?: string;
  /** That table's catalog status key (MESITA-5642), the cell's data mark. */
  reserveStatus?: string;
  /** The table's day and time, for the button's spoken label. */
  reserveDetail?: string;
  className?: string;
  cellClassName?: string;
}) {
  const holding = Boolean(reserveLabel);
  const getSupabase = useLazyBrowserSupabase();
  const boxes = cardOfferBoxes(offers);
  const showReserve = reservable || holding;
  if (!showReserve && boxes.length === 0 && !premier) return null;
  const marks = !(bare && showReserve && boxes.length > 0);
  const kinds = [...(premier ? ["premier"] : []), ...(showReserve ? ["reserve"] : []), ...boxes.map((b) => b.key)];
  const ink = "bg-neutral-950 text-white border-l border-white/25 first:border-l-0";
  return (
    <div
      className={cn("grid w-full grid-flow-col", halves ? "auto-cols-fr" : "auto-cols-[minmax(max-content,1fr)]", className)}
      data-place-banner={kinds.join("-")}
    >
      {premier ? (
        <span className={cn(CARD_BUTTON_BOX, BANNER_CELL, "bg-[#E9C46A] text-neutral-950", cellClassName)} data-card-premier>
          <PremierRosette className="h-4 w-4 shrink-0" fill="#141414" check="#fff" decorative />
          Premier
        </span>
      ) : null}
      {showReserve ? (
        <PushLink
          href={reserveHref}
          aria-label={
            holding
              ? `${reserveLabel} at ${name}${reserveDetail ? `, ${reserveDetail}` : ""}. Change or cancel it.`
              : `Reserve at ${name}`
          }
          data-card-table={holding ? reserveStatus : undefined}
          className={cn(CARD_BUTTON_BOX, BANNER_CELL, mono ? ink : "bg-reserve text-reserve-foreground", cellClassName)}
          data-tile-reserve
        >
          {marks ? <CalendarCheck className="h-4 w-4 shrink-0" aria-hidden /> : null}
          {holding ? reserveLabel : "Reserve"}
        </PushLink>
      ) : null}
      {boxes.map((b) => (
        <PushLink
          key={b.key}
          href={offerHref}
          aria-label={`${b.words} at ${name}`}
          onClick={() => {
            if (placeId) trackEvent(getSupabase(), "offer_chip_tap", { place_id: placeId, voucher: b.voucher });
          }}
          className={cn(CARD_BUTTON_BOX, BANNER_CELL, "gap-0.5", mono ? ink : b.tone, cellClassName)}
          data-tile-bonus
          data-card-offer={b.key}
        >
          {/* Words only, with the Pay page's discounts mark (MESITA-5348). */}
          {bare && marks ? <BadgePercent className="h-4 w-4 shrink-0" aria-hidden /> : null}
          {b.word}
          {bare ? null : <PercentBox pct={b.pct} invert={mono} />}
        </PushLink>
      ))}
    </div>
  );
}

/** A Premier place on a card: a gold pill on the photo, the card buttons'
 *  box (CARD_BUTTON_BOX) with a 1px black border (MESITA-5063: the border
 *  keeps the gold visible on a bright photo). The gold, dark type, a
 *  black rosette (MESITA-5052). A label, so a tap falls through to the photo.
 *
 *  `save`: Home's card. SAVE'S MIRROR on the photo (Pato, MESITA-5065:
 *  "premier at the bottom … symmetrical to save button but on top of the
 *  image"): Save's width, (100% − 25px) / 2 (the photo and the info box are
 *  the same width; the info box spends 1px of border, 2 × 8px of padding and
 *  the 8px gap), 8px from the left, 9px up (its border + 8px) so it shares
 *  Save · Share's line.
 *  `rail`: Search's rail card, on Save · Share's line too (MESITA-5066,
 *  Pato: "premier at the bottom"): 12px from the photo's left and bottom,
 *  the rail's step (RAIL_CARD_ACTIONS bottom-3). As wide as the word: the
 *  132px photo is narrower than Save. */
export function PremierPill({
  placement = "save",
  className,
}: {
  /** `top`: Home's card since MESITA-5090 (Pato's sketch: Premier at the
   *  photo's top-left, the offer display along its bottom), 8px in. SAVE'S
   *  SIZE (Pato, MESITA-5117: "premier must be same size than save or share
   *  buttons"): Save's width, (100% − 25px) / 2, and its h-8. */
  placement?: "save" | "rail" | "top";
  className?: string;
}) {
  return (
    <p
      className={cn(
        CARD_BUTTON_BOX,
        "pointer-events-none absolute left-2 z-10 flex items-center justify-center gap-1.5 border border-[#141414] bg-[#E9C46A] px-2.5 font-sans text-sm font-semibold text-neutral-950",
        placement === "top" ? "top-2 w-[calc((100%-25px)/2)]" : placement === "save" ? "bottom-[9px] w-[calc((100%-25px)/2)]" : "bottom-3 left-3",
        className,
      )}
      data-card-premier
    >
      <PremierRosette className="h-4 w-4" fill="#141414" check="#fff" decorative />
      Premier
    </p>
  );
}

/** One still banner cell: a mark and a word, centred, never wrapped. 3px
 *  inside (6 under MESITA-5129, 8 before) and 4px between mark and word:
 *  Search's four cells, two with a percent box, fit a 360px phone
 *  (MESITA-5131). The cells share the row, so the 3px shows only where the
 *  row is full. */
export const BANNER_CELL =
  "pointer-events-auto relative flex min-w-0 items-center justify-center gap-1 px-[3px] font-sans text-xs font-semibold whitespace-nowrap focus-visible:ring-primary outline-none focus-visible:ring-2";

/** The Search map card's top strip (MESITA-3444): the same slides on the
 *  same beat (MESITA-3467), part of the card (its tap opens the place). */
export function OfferStrip({
  name,
  slides,
  className,
}: {
  name: string;
  slides: OfferSlide[];
  className?: string;
}) {
  const live = useOfferSlide(slides);
  if (slides.length === 0) return null;
  return (
    <p
      className={cn(
        CARD_BUTTON_BOX,
        OFFER_BOX,
        slides[live.index].tone,
        "pointer-events-none",
        className,
      )}
      aria-label={offersLabel(name, slides)}
      data-tile-bonus
    >
      <OfferTrack slides={slides} index={live.index} previous={live.previous} />
    </p>
  );
}

/** Where a slide's tap goes: the place's Offers page (/place/<id>/offers
 *  since MESITA-4379), no offer's sheet open (MESITA-4358; it ticked the
 *  offer on screen, MESITA-4219). `from=wallet` (MESITA-3883): a paid offer
 *  pops back to the Loyalty Card that opened Offers instead of replacing
 *  Offers with it, and a cold-open Back falls to the card. No forward
 *  control reads it (MESITA-4601). */
export function offerHref(
  placeHref: string,
  slide: OfferSlide,
  fromWallet = false,
): string {
  return `${placeHref}/offers?rewards=${slide.section ?? "prepayment"}${fromWallet ? "&from=wallet" : ""}`;
}
