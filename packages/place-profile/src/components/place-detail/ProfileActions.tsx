"use client";

import {
  CalendarCheck,
  Check,
  Tag,
  Heart,
  Map as MapIcon,
  Phone,
  Rocket,
  Share2,
  Smartphone,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type React from "react";
import { useMemo, useState } from "react";

import type { NeedsAppKey, PlaceActions } from "../../actions";
import { inertButtonProps } from "../../actions";
import type { PlaceDetail } from "../../place-detail";
import { cn } from "../../lib/cn";
import { usePlaceProfileT } from "../../i18n";
import { mesitaRowState } from "../../lib/mesita-row";
import { DEFAULT_CURRENCY } from "../../lib/money";
import { creditsRow } from "../../lib/credits-row";
import { reserveTimes } from "../../lib/reserve-times";
import { TEN_MIN, useTenMinuteClock } from "./ten-minute-clock";
import { OfferTrack, offersLabel, ROW_TICK_MS, ROW_TICKS_PER_CHANGE, useOfferSlide, type OfferSlide } from "./offer-slides";
import { OffTileSheet, type OffTile } from "./OffTileSheet";
import { buildDirectionsUrl } from "../../lib/maps-link";
import { CHANNEL_WHATSAPP } from "../../lib/channel-icons";


// THREE ROWS OF TILES (Pato, 2026-11-28, MESITA-5157: "add three lines
// instead of 2: save maps contact share upgrade / credits long (only if has
// credits) / reserve offers"):
//
//   [ Save ] [ Maps ] [ Contact ] [ Share ] [ Upgrade ]   dark grey, glyph over label
//   [            Credits            MX$120 ]           pinned, only with credit here
//   [ Reserve  TODAY 20:00 ] [ Offers  PREPAY +50% ]      pinned, halves
//
// EVERY ROW THE SAME HEIGHT, RESERVE AND OFFERS SIDEWAYS (Pato, 2026-11-29,
// MESITA-5163: "all buttons must be same height … reserve word at the left,
// and reserve offers at its right … not vertical grid, but horizontal, as in
// prev versions"): each half is the 52px box again, the glyph over the word
// at the left and the coloured value box at the right, as from MESITA-4159
// to MESITA-5141. The 1.5× tall stacked halves (MESITA-5157) gave way.
//
// DARK GREY, NOT BLACK (MESITA-5157: "dark buttons are okay dark but not
// that darky, like gray dark is better and cleaner"): every tile is
// TILE_INK. RESERVE AND OFFERS 1.5× THE TILES ("make the buttons a bit
// taller … 1.5 height of top 5 buttons"): 78px. OFFERS SAYS THE WORD AND THE
// BONUS ("Prepay (+20% Bonus) … mention word bonus … but not x amount"):
// "Prepay +20% Bonus" in the green box.
// The thirds below (MESITA-5142) gave way to this.
//
// THREE BOXES (Pato, 2026-11-28, MESITA-5142: "Reserve. Credits. Offers. 3
// boxes."): the row is equal thirds, 8px apart like the tiles above, each
// the same black box. A third has no room for a word beside an inner box, so
// each box stacks: the glyph and word on top in white, the value under them
// in its own small inner box the box's width. Reserve's is red (the next
// times, or the guest's table), Credits' white with the guest's spendable
// credit here ("MX$0" signed out), Offers' the slide's own colour with
// the words alone. Credits opens the guest's Loyalty Card at this place.
// It was two halves, Reserve · Offers, from MESITA-4159 to MESITA-5141.
//
// ROW 2 IS TWO BUTTONS (Pato, MESITA-4151: "showing the wallet balance there
// and the pay button is not really relevant ... pay is already in the bottom
// menu, and wallet too ... reservations button must be black, and the offers
// button must be moving ... just like the banner in home"). Reserve is the
// black ink tile, always drawn (MESITA-3078): live where the place takes
// bookings, an "Off" pill and the Off sheet where it doesn't. Offers is
// a black tile whose words rotate through every offer the place sells, whole
// (MESITA-4155): "Prepay MX$200, Get MX$220" for each voucher, sizes first,
// then "Pay with Mesita, Get 5% Back"; a slide every 2s on Home's beat.
// The slide under the finger is the door: a voucher opens the Offers page at
// its section, Pay opens Pay. With no offer here it is the grey Off tile (MESITA-4205)
// (MESITA-4180, Pato: "off feels like gone, like sold out").
// Four tiles (Reserve · Prepay · Wallet · Pay) from MESITA-3574 to 4150.
//
// Row 1: Save is the heart (MESITA-2521); once saved only the heart turns
// red (MESITA-2635). Maps opens Google Maps routing to the place
// (MESITA-2619). Upgrade opens the host's sheet on every place (MESITA-3201).
// Every button is 44px or more (MESITA-2324). A missing callback leaves its
// button visible and inert, so admin's preview keeps the consumer's shape.

// THE TILES ARE ONE STEP DARKER THAN --fill (Pato, MESITA-2647: "make the
// four gray buttons a bit darker, just a bit, minimum"): the border grey at
// 60% over the white band ≈ #e9e9e9 (bg-muted is #efefef); hover 80%.
// THE ROWS' LAYOUT AND A TILE'S BOX ARE WRITTEN ONCE (Pato, MESITA-2701:
// "the placeholders must be similar to the page you are loading, like the
// sizes"): read here and by ProfileSummarySkeleton, which lays its bones
// out in them. The ink row is the tiles' 56px.

/** The tiles row's wrapper in the band (the Mesita row rides in the sticky
 *  block since MESITA-3330; ONE GAP EVERY WAY, Pato, MESITA-2823). */
export const PROFILE_ACTIONS_CLASS = "flex flex-col gap-2";
/** Row 1: five grey tiles, 8px apart, Save · Maps · Contact · Share ·
 *  Upgrade (Pato, MESITA-3426: "maybe do return the 5 and 3 buttons grid";
 *  three a row from MESITA-3419 to MESITA-3425). */
export const PROFILE_TILES_ROW_CLASS = "grid grid-cols-5 gap-2";
/** Row 1 without Upgrade (MESITA-5669): the same four tiles, a quarter of
 *  the row each. Only `PlaceActions.showUpgrade === false` draws it. */
export const PROFILE_TILES_ROW_FOUR_CLASS = "grid grid-cols-4 gap-2";
/** A tile's box: 52px, the glyph over the label (MESITA-3426: five a row is
 *  ~59px wide on a 360px phone, too narrow for them side by side). It was
 *  40px with the glyph beside the label (MESITA-3421, MESITA-3423) and 56px
 *  glyph-over-label before that. */
export const PROFILE_TILE_BOX_CLASS =
  "flex h-13 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1";
/** Row 2, pinned: Reserve · Offers, two equal columns (MESITA-4169: "50% and
 *  50%"; 2/5 · 3/5 before that). Credits is its own long row above. */
export const PROFILE_MESITA_ROW_CLASS = "grid grid-cols-2 gap-2";

/** The tiles' ink: dark grey, not black (MESITA-5157). */
const TILE_INK = "bg-[#3a3a3a] text-paper";

/** A Mesita tile's box: the grey tile's own (MESITA-3419, MESITA-3421). */
export const PROFILE_MESITA_TILE_BOX_CLASS = PROFILE_TILE_BOX_CLASS;

/** A BLACK BOX WITH THE MOVING BOX INSIDE (Pato, 2026-11-16, MESITA-4184:
 *  "black box but with red box inside"; design review pick A): the tile is
 *  the ink of the row above at the SAME 52px HEIGHT (Pato: "THE BUTTONS MUST
 *  BE SAME HEIGHT AS TOP BUTTONS"), the icon over the word at the left, and
 *  the coloured box inside at the right with a 6px black frame. The colour
 *  ran edge to edge from MESITA-4164; an inset 32px chip before that. */
const ROW_TILE = TILE_INK + " flex-row items-stretch gap-1.5 overflow-hidden p-1.5 text-xs font-semibold transition hover:opacity-90 active:scale-[0.99]";
// The glyph over the word, as in the row above, in one fixed width: the
// boxes say "Reserve" and "Offers" (Pato, MESITA-4171).
const ROW_LEAD = "flex w-13 shrink-0 flex-col items-center justify-center gap-1";
// A longer word (the Loyalty Card's "Add Funds, Get a Bonus", MESITA-4577):
// the glyph beside it, two lines at 14px, left-aligned.
const WIDE_LEAD = "flex w-[8.5rem] shrink-0 items-center gap-2 px-2 text-left text-sm leading-tight";
// The moving box: rounded inside the frame, a small caption over the words
// at 14px so "+100% Bonus" fits a 360px phone (18px before, MESITA-4167).
const ROW_CHIP = "relative min-w-0 flex-1 overflow-hidden rounded-md text-sm leading-tight font-bold tabular-nums";
const RESERVE_CHIP = "bg-[#DA3743] text-white";
// Stripe Link green, the offers' one green (MESITA-4210).
const OFFERS_CHIP = "bg-[#00D66F] text-neutral-950";
const OFF_CHIP = "bg-paper/15 text-paper/70 flex items-center justify-center";

// THE CREDITS ROW'S OWN COLOUR (MESITA-6380: "its own colour so it is the
// first thing the eye lands on"): the whole 52px row in Mesita pink
// (brand-pink-text, #e10069, white words at 4.77:1), the glyph at the left
// and the words beside it. It was a grey tile with a white amount box
// (MESITA-5247, MESITA-5284).
const CREDITS_ROW =
  "w-full flex-row justify-start gap-3 bg-[#e10069] px-3 text-white transition hover:opacity-90 active:scale-[0.99]";

/** A half's lead: the glyph over the word, as in the tiles above. */
function RowLead({ Icon, word }: { Icon: LucideIcon; word: string }) {
  return (
    <span className={ROW_LEAD}>
      <Icon className={MESITA_TILE_ICON} strokeWidth={2.25} />
      <span>{word}</span>
    </span>
  );
}

// The grey tile every row-1 button wears: dark ink, white words.
const tileBtn = cn(
  PROFILE_TILE_BOX_CLASS,
  TILE_INK + " hover:opacity-90 text-xs font-semibold transition active:scale-[0.99]",
);

/** Does this tile wear the phone mark (MESITA-6437)? */
function needsApp(actions: PlaceActions | undefined, key: NeedsAppKey): boolean {
  return actions?.needsApp?.keys.includes(key) === true;
}

/** THE PHONE MARK (MESITA-6437): a small phone in the tile's top right
 *  corner, on a tile the web hands to the app. Drawn only when the host
 *  names the tile in `needsApp`; the tile carries `relative`. */
function NeedsAppMark() {
  return (
    <span
      aria-hidden
      data-needs-app
      className="pointer-events-none absolute top-1 right-1 flex h-3.5 w-3.5 items-center justify-center"
    >
      <Smartphone className="h-3 w-3 opacity-80" strokeWidth={2.5} />
    </span>
  );
}

function ActionTile({
  Icon,
  label,
  live,
  onClick,
  pressed,
  ariaLabel,
  dialog = false,
  className,
  iconClassName,
  dataDirectionsUrl,
  disabled = false,
  mark = false,
  children,
}: {
  Icon?: LucideIcon;
  label: string;
  live: boolean;
  onClick?: () => void;
  pressed?: boolean;
  ariaLabel?: string;
  dialog?: boolean;
  className?: string;
  iconClassName?: string;
  /** The Directions tile carries its Google Maps link for inspection. */
  dataDirectionsUrl?: string;
  /** A blocked tile (Reserve where the place takes no bookings): drawn,
   *  never hidden (MESITA-3078), `disabled`, faded, no hover. */
  disabled?: boolean;
  /** The phone mark: the web opens the app for this tile (MESITA-6437). */
  mark?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      {...(live && onClick
        ? {
            onClick,
            ...(pressed !== undefined ? { "aria-pressed": pressed } : {}),
            ...(dialog ? { "aria-haspopup": "dialog" as const } : {}),
          }
        : inertButtonProps(false))}
      aria-label={ariaLabel}
      data-directions-url={dataDirectionsUrl}
      disabled={disabled}
      // NEVER LOOKS BLOCKED (Pato, MESITA-3423: "don't make the reserve button
      // look blocked. make it gray too"): a tile with nothing behind it is the
      // same grey tile; only the screen reader hears why (aria-label).
      className={cn(tileBtn, disabled && "hover:opacity-100 active:scale-100", mark && "relative", className)}
    >
      {mark ? <NeedsAppMark /> : null}
      {children ??
        (Icon ? (
          <Icon
            className={cn("h-[18px] w-[18px] shrink-0", iconClassName)}
            strokeWidth={2.25}
          />
        ) : null)}
      <span className="max-w-full truncate">{label}</span>
    </button>
  );
}

export function ProfileActions({
  place,
  actions,
  className,
}: {
  place: PlaceDetail;
  actions?: PlaceActions;
  className?: string;
}) {
  const hasWhatsApp = Boolean(place.channels.whatsapp_url);
  const saved = actions?.saved === true;
  const onSave = actions?.onSave;
  const onContact = actions?.onContact;
  const onShare = actions?.onShare;
  const onOpenLink = actions?.onOpenLink;
  const onBoost = actions?.onBoost;
  // Only an explicit false hides Upgrade (MESITA-5669): a host that says
  // nothing keeps the five tiles.
  const showUpgrade = actions?.showUpgrade !== false;
  const directionsUrl = buildDirectionsUrl(place);

  return (
    <div className={cn(PROFILE_ACTIONS_CLASS, className)}>
      <div
        className={showUpgrade ? PROFILE_TILES_ROW_CLASS : PROFILE_TILES_ROW_FOUR_CLASS}
        data-profile-actions="tiles"
      >
        <ActionTile
          Icon={Heart}
          // SAVE, NOT LIKE (Pato, MESITA-2668: "use word save instead of
          // liked but keep the heart"), as on the Home tile and the Search
          // card.
          label={saved ? "Liked" : "Like"}
          live={Boolean(onSave)}
          onClick={onSave}
          pressed={saved}
          mark={needsApp(actions, "save")}
          // LIKED IS A RED HEART, NOT A RED TILE (Pato, MESITA-2635: "that
          // red is just too red"): the tile stays grey like its neighbours
          // and only the glyph fills, the way Instagram marks a like. ITS
          // OUTLINE IS WHITE (Pato, MESITA-4408: "when liked, add a white
          // border to save for better contrast in the blackbox"): the stroke
          // is the glyph's text colour, so the red fill reads on the black tile.
          iconClassName={cn(saved && "fill-destructive text-white")}
        />
        <ActionTile
          // The folded map again (Pato, MESITA-2669: "MAYBE for directions do
          // use a map"), first worn in MESITA-2649. The car (MESITA-2640,
          // MESITA-2668), Signpost (MESITA-2638), Route (MESITA-2635) and the
          // paper plane each lived a night. Imported as MapIcon so it never
          // shadows the global Map.
          Icon={MapIcon}
          label="Maps"
          live={Boolean(onOpenLink)}
          onClick={onOpenLink ? () => onOpenLink(directionsUrl) : undefined}
          ariaLabel="Directions in Google Maps"
          dataDirectionsUrl={directionsUrl}
        />
        <ActionTile
          label="Contact"
          live={Boolean(onContact)}
          onClick={onContact}
          ariaLabel="Contact"
          dialog
        >
          {hasWhatsApp ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={CHANNEL_WHATSAPP}
              alt=""
              aria-hidden
              className="h-[18px] w-[18px] shrink-0"
            />
          ) : (
            <Phone className="h-[18px] w-[18px] shrink-0" strokeWidth={2.25} />
          )}
        </ActionTile>
        <ActionTile
          Icon={Share2}
          label="Share"
          live={Boolean(onShare)}
          onClick={onShare}
          ariaLabel="Share"
        />
        {showUpgrade ? (
          <ActionTile
            Icon={Rocket}
            label="Upgrade"
            live={Boolean(onBoost)}
            onClick={onBoost}
            ariaLabel="Upgrade this place"
            mark={needsApp(actions, "upgrade")}
          />
        ) : null}
      </div>
    </div>
  );
}

/** THE MESITA ROW, PINNED (Pato, MESITA-3330: "the dark buttons must not be
 *  scrollable, those stuck at the top"): Reserve · Offers ride in
 *  PlaceDetailBody's sticky block with the tab strip; the black tiles above
 *  scroll away with the summary. */
export function MesitaActions({
  place,
  actions,
}: {
  place: PlaceDetail;
  actions?: PlaceActions;
}) {
  const row = mesitaRowState(place, actions?.vouchersLoading === true);
  const t = usePlaceProfileT();
  // The paused line in the guest's language (MESITA-5822): lib/mesita-row
  // names it in English for the phone's copy too.
  const offersNote = row.offers.noteKey ? t(row.offers.noteKey) : row.offers.note;
  // AN OFF TILE STILL ANSWERS (Pato, MESITA-3583): it opens one sheet saying why.
  const [offOpen, setOffOpen] = useState<OffTile | null>(null);
  const onReserve = actions?.onReserve;
  const onOpenRewards = actions?.onOpenRewards;
  // EVERY SLIDE OPENS THE OFFERS PAGE (Pato, MESITA-4173: "The offers
  // button must not redirect to pay"): the Pay slide too, which went to
  // Pay.
  const openSlide = (slide: OfferSlide) =>
    onOpenRewards ? () => onOpenRewards(slide.section ?? "prepayment") : undefined;
  // An offers-only place draws the green tile alone, full width
  // (MESITA-5021). The Off Reserve twin, and the times that used to tick
  // beside it, stay off the page. Offers still draws when it is Off, so a
  // reservations-only place can say it has none.
  const reserveLive = Boolean(actions?.reservation) || row.reserve.works;
  const offersLive = row.offers.works || row.offers.loading;
  const showReserve = reserveLive || !offersLive;
  // CREDITS, ITS OWN LONG ROW, ONLY WITH CREDIT HERE (MESITA-5157).
  const credit = place.money?.balance?.spendable_cents ?? 0;
  return (
    <div className="flex flex-col gap-2">
    {credit > 0 ? <CreditsTile place={place} onOpen={actions?.onOpenCredits} mark={needsApp(actions, "credits")} /> : null}
    <div className={showReserve ? PROFILE_MESITA_ROW_CLASS : "grid grid-cols-1 gap-2"} data-profile-actions="mesita">
      {offOpen ? (
        <OffTileSheet tile={offOpen} line={offOpen === "offers" ? offersNote : undefined} onClose={() => setOffOpen(null)} />
      ) : null}
      {showReserve ? (
        actions?.reservation ? (
          <TableTile r={actions.reservation} onReserve={onReserve} />
        ) : row.reserve.works ? (
          <ReserveTile place={place} onReserve={onReserve} mark={needsApp(actions, "reserve")} />
        ) : (
          <button
            type="button"
            onClick={() => setOffOpen("reserve")}
            aria-haspopup="dialog"
            aria-label="Reserve, off: this place doesn't offer reservations"
            className={cn(PROFILE_MESITA_TILE_BOX_CLASS, ROW_TILE)}
          >
            <RowLead Icon={CalendarCheck} word="Reserve" />
            <span className={cn(ROW_CHIP, OFF_CHIP)} aria-hidden>
              Off
            </span>
          </button>
        )
      ) : null}
      {row.offers.works ? (
        <OffersTile
          name={place.name}
          slides={row.offers.slides}
          open={openSlide}
          placeRow
          mark={needsApp(actions, "offers")}
        />
      ) : (
        <button
          type="button"
          {...(row.offers.loading ? inertButtonProps(false) : { onClick: () => setOffOpen("offers"), "aria-haspopup": "dialog" as const })}
          aria-label={row.offers.loading ? "Offers, loading" : "Offers, off: this place has no offers"}
          className={cn(PROFILE_MESITA_TILE_BOX_CLASS, ROW_TILE)}
        >
          <RowLead Icon={Tag} word="Offers" />
          <span className={cn(ROW_CHIP, OFF_CHIP)} aria-hidden>
            {row.offers.loading ? "…" : "Off"}
          </span>
        </button>
      )}
    </div>
    {/* ONCE, UNDER THE ROW (MESITA-6437): the web says where the marked
        tiles go. */}
    {actions?.needsApp && actions.needsApp.keys.length > 0 && actions.needsApp.note ? (
      <p className="text-muted-foreground flex items-center justify-center gap-1 text-xs" data-needs-app-note>
        <Smartphone className="h-3 w-3 shrink-0" strokeWidth={2.25} aria-hidden />
        <span>{actions.needsApp.note}</span>
      </p>
    ) : null}
    </div>
  );
}

/** THE CREDITS ROW (MESITA-5142, a long row since MESITA-5157): the guest's
 *  spendable credit at this place, drawn only when there is some. A REASON TO
 *  COME BACK (Pato, 2026-12-08, MESITA-6380): it says "You have MX$1,150
 *  here" (the server's number) and, while a bonus is pending, "+MX$150 bonus
 *  ready at 21:30" under it, in the guest's language (lib/credits-row.ts). The
 *  Reserve · Offers row's 52px, in Mesita pink so the eye lands on it first.
 *  Tap: the Loyalty Card. */
function CreditsTile({ place, onOpen, mark = false }: { place: PlaceDetail; onOpen?: () => void; mark?: boolean }) {
  const t = usePlaceProfileT();
  // The bonus time is the device's clock: null on the server render, so the
  // second line arrives with the client and never shows the server's time.
  const clock = useTenMinuteClock();
  const row = creditsRow(
    place.money?.balance,
    place.money?.currency || place.currency || DEFAULT_CURRENCY,
    clock === null ? null : Date.now(),
  );
  if (!row) return null;
  const here = t(row.here.key, row.here.values);
  const bonus = row.bonus ? t(row.bonus.key, row.bonus.values) : null;
  return (
    <button
      type="button"
      {...(onOpen ? { onClick: onOpen } : inertButtonProps(false))}
      aria-label={`${here}.${bonus ? ` ${bonus}.` : ""} Opens your Loyalty Card.`}
      data-profile-actions="credits"
      className={cn(PROFILE_TILE_BOX_CLASS, CREDITS_ROW, mark && "relative")}
    >
      {mark ? <NeedsAppMark /> : null}
      <Wallet className={MESITA_TILE_ICON} strokeWidth={2.25} aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col items-start justify-center text-left">
        <span className="truncate text-base leading-tight font-bold tabular-nums">{here}</span>
        {bonus ? <span className="truncate text-xs leading-tight font-semibold tabular-nums opacity-90">{bonus}</span> : null}
      </span>
    </button>
  );
}

/** THE RESERVE BOX (Pato, 2026-11-16, MESITA-4159: "do the same with
 *  reservations, show ... hours to reserve ... it must be open at that time
 *  and ... a relevant time where people usually reserve"): OpenTable red,
 *  the glyph over "Reserve" at the left, a black box at the right rotating
 *  every open half hour of the next 24 hours (lib/reserve-times.ts,
 *  MESITA-4176) on the Offers beat. They
 *  are times to ask for, not free tables: the agent still phones the place. */
function ReserveTile({ place, onReserve, mark = false }: { place: PlaceDetail; onReserve?: () => void; mark?: boolean }) {
  // The clock only says when to read again; the times start 30 minutes from
  // the real now.
  const clock = useTenMinuteClock();
  const slides = useMemo<OfferSlide[]>(
    () =>
      clock === null
        ? []
        : reserveTimes(place, Date.now()).map((t) => ({
            key: `${t.day}-${t.time}`,
            // Caption over the big time (MESITA-4167): TODAY / 20:30.
            lead: t.day,
            pill: t.time,
            pillShort: t.time,
            short: "",
            spoken: `${t.day} ${t.time}`,
            section: null,
            tone: "",
          })),
    [clock, place],
  );
  // A time a second, on the row's even ticks; the offer moves on the odd
  // ones, half a second later (MESITA-4170).
  const live = useOfferSlide(slides, ROW_TICK_MS, { every: ROW_TICKS_PER_CHANGE });
  return (
    <button
      type="button"
      {...(onReserve ? { onClick: onReserve, "aria-haspopup": "dialog" as const } : inertButtonProps(false))}
      aria-label={
        slides.length > 0
          ? `Reserve a table: ${slides.length} times, from ${slides[0].spoken}`
          : "Reserve a table"
      }
      className={cn(PROFILE_MESITA_TILE_BOX_CLASS, ROW_TILE, mark && "relative")}
    >
      {mark ? <NeedsAppMark /> : null}
      <RowLead Icon={CalendarCheck} word="Reserve" />
      {/* Beside the word (MESITA-5163): TODAY small over 20:00 big. Before
          the clock runs (the server render) the red box stands empty. */}
      <span className={cn(ROW_CHIP, RESERVE_CHIP)}>
        {slides.length > 0 ? <OfferTrack slides={slides} index={live.index} previous={live.previous} plain /> : null}
      </span>
    </button>
  );
}

/** THE OFFERS TILE (MESITA-4151): Home's offer button in the row's tile
 *  box. The words move on the shared beat; the box takes the slide's colour.
 *  The slide on screen when the finger lands is the door, and the tile holds
 *  that slide while the finger is down (MESITA-4217). */
/** The Offers box (MESITA-4169), also the Loyalty Card's (MESITA-4269, Pato:
 *  "literally just reuse this box there"). */
export function OffersTile({
  name,
  slides,
  open,
  label = "Offers",
  className,
  full = false,
  placeRow = false,
  mark = false,
}: {
  name: string;
  slides: OfferSlide[];
  open: (slide: OfferSlide) => (() => void) | undefined;
  /** The tile's word. The Loyalty Card page says "Add Funds, Get a Bonus"
   *  (Pato, 2026-11-21, MESITA-4577: "put that green box in a black box …
   *  call the box add funds, get bonus"): the glyph beside two short lines,
   *  in a wider lead, so the chip keeps the rest. */
  label?: string;
  /** The Loyalty Card draws it full width and taller (MESITA-4577). */
  className?: string;
  /** The whole offer in one line (the Loyalty Card's wide tile, MESITA-4615). */
  full?: boolean;
  /** The place screen's half (MESITA-5163). */
  placeRow?: boolean;
  /** The phone mark: the web opens the app for this tile (MESITA-6437). */
  mark?: boolean;
}) {
  const wide = label !== "Offers";
  // ONE STILL SLIDE (MESITA-6374): "PREPAY UP TO" small over "+N% Bonus",
  // the best voucher the guest can buy here.
  void placeRow;
  const live = useOfferSlide(slides, ROW_TICK_MS, { every: ROW_TICKS_PER_CHANGE, phase: 1 });
  const [held, setHeld] = useState<number | null>(null);
  const index = held ?? live.index;
  const slide = slides[index];
  const run = open(slide);
  // HELD ONLY WHILE A FINGER IS DOWN (MESITA-4217): the slide under the
  // finger is the door, and the tap lets go. A focus hold froze the box after
  // a click or once the Offers sheet handed focus back.
  const hold = () => setHeld((h) => h ?? live.index);
  const release = () => setHeld(null);
  return (
    <button
      type="button"
      {...(run
        ? {
            onClick: () => {
              run();
              release();
            },
          }
        : inertButtonProps(false))}
      aria-label={offersLabel(name, slides)}
      onPointerDown={hold}
      onPointerUp={() => setTimeout(release, 0)}
      onPointerCancel={release}
      onPointerLeave={release}
      className={cn(PROFILE_MESITA_TILE_BOX_CLASS, ROW_TILE, mark && "relative", className)}
      data-tile-bonus
    >
      {mark ? <NeedsAppMark /> : null}
      <span className={wide ? WIDE_LEAD : ROW_LEAD}>
        <Tag className={MESITA_TILE_ICON} strokeWidth={2.25} />
        <span>{label}</span>
      </span>
      {/* THE CHIP WEARS THE OFFER ON SCREEN'S COLOUR (MESITA-4207). */}
      <span className={cn(ROW_CHIP, "transition-colors duration-300", slides[index]?.tone ?? OFFERS_CHIP)}>
        <OfferTrack slides={slides} index={index} previous={held === null ? live.previous : null} plain full={full} />
      </span>
    </button>
  );
}

/** YOUR TABLE HERE IS THE RESERVE TILE (MESITA-4404, Pato: "If booked,
 *  don't show reserve button. Just show the reservation there in a big red
 *  block, and when you click that, you can book other thing … also
 *  occupating 50% of space"; red while Booking too). A guest holds at most
 *  one live table per place (MESITA-3640). The Reserve tile's frame and red
 *  box, standing still: the day over the big time, the state under the
 *  glyph (Booking / Booked). Tap opens the Reserve page, which starts on
 *  Your table: Change it · Cancel it (MESITA-4403). It was a grey strip
 *  under the row (MESITA-3640 to MESITA-4404). RED EDGE TO EDGE
 *  (MESITA-4407, Pato: "LITERALLY MAKE THE WHOLE BOX RED"): no black frame,
 *  no inner box. */
function TableTile({
  r,
  onReserve,
}: {
  r: NonNullable<PlaceActions["reservation"]>;
  onReserve?: () => void;
}) {
  const { weekday, date, time } = r;
  const day = `${weekday} ${date}`.trim();
  const state = r.confirmed ? "Booked" : "Booking";
  // ONE ORDER, LEFT TO RIGHT (Pato, 2026-11-18, MESITA-4435: "red box must
  // have more design. better order"): a calendar badge (month over
  // date), then the state small over the weekday and time big, then a
  // chevron; still red edge to edge (MESITA-4407). It was the glyph and
  // the word at the left with the day over the time in the middle.
  // NO WHITE BOX (MESITA-4438, Pato: "no it must white box just white
  // text"): month over date is white text on the red, like the rest.
  // THE ROW'S TWO SIZES (MESITA-4438, Pato: "keep standarized text in the
  // red box"): small words are the tiles' text-xs semibold (Saved, Maps,
  // Offers), the date and the weekday · time the chips' text-sm extrabold
  // ("Off"); no 10px caps, no 16/18px numbers.
  // A HALF LIKE ITS NEIGHBOUR (MESITA-5142, sideways since MESITA-5163):
  // the grey box, the state at the left (a tick once Booked, a pulsing dot
  // while Booking, over the word), the day small over the time big in the red
  // box at the right. The aria-label still says it all.
  const slide: OfferSlide = {
    key: "table",
    lead: weekday,
    pill: time || date,
    pillShort: time || date,
    short: "",
    spoken: "",
    section: null,
    tone: "",
  };
  return (
    <button
      type="button"
      onClick={onReserve ?? r.onOpen}
      data-profile-actions="reservation"
      data-reservation-state={r.confirmed ? "booked" : "booking"}
      aria-label={`Your table here: ${state}, ${day}${time ? `, ${time}` : ""}. Opens Reserve to change or cancel it.`}
      className={cn(PROFILE_MESITA_TILE_BOX_CLASS, ROW_TILE)}
    >
      <span className={ROW_LEAD}>
        {r.confirmed ? (
          <Check className={MESITA_TILE_ICON} strokeWidth={3} aria-hidden />
        ) : (
          <span aria-hidden className="flex h-[18px] items-center"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" /></span>
        )}
        <span>{state}</span>
      </span>
      <span className={cn(ROW_CHIP, RESERVE_CHIP)}>
        <OfferTrack slides={[slide]} index={0} previous={null} plain />
      </span>
    </button>
  );
}

/** The sticky block the Mesita row and the tab strip share: white, full
 *  width (the body's 16px sides undone), above the boxes (MESITA-3330).
 *  mb-1: 12 (the column's gap-3) + 4 = 16px under the strip's hairline on
 *  every tab at rest, the same as the 16px sides (MESITA-3379; Overview had
 *  12, Rewards 16, Reviews 32). The margin is not painted: pinned, content
 *  meets the hairline as under any sticky header. */
export const PLACE_STICKY_BLOCK_CLASS = "bg-card sticky top-0 z-20 -mx-4 mb-1 flex flex-col";
/** The Mesita row inside it: 16px sides, 16px under, a hairline, then the
 *  strip (8px over for the corner badges from MESITA-3421 to MESITA-3424). */
export const PLACE_STICKY_ROW_CLASS = "border-border border-b px-4 pb-4";

/** A Mesita tile's glyph: the grey tiles' 18px. */
const MESITA_TILE_ICON = "h-[18px] w-[18px] shrink-0";
