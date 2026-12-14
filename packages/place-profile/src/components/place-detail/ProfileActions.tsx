"use client";

import {
  CalendarCheck,
  Check,
  HandCoins,
  Tag,
  Heart,
  Map as MapIcon,
  Phone,
  Share2,
  Smartphone,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type React from "react";

import type { NeedsAppKey, PlaceActions } from "../../actions";
import { inertButtonProps } from "../../actions";
import type { PlaceDetail } from "../../place-detail";
import { cn } from "../../lib/cn";
import { usePlaceProfileT } from "../../i18n";
import { mesitaRowState } from "../../lib/mesita-row";
import { DEFAULT_CURRENCY } from "../../lib/money";
import { creditsRow } from "../../lib/credits-row";
import { TEN_MIN, useTenMinuteClock } from "./ten-minute-clock";
import { offersLabel } from "./offer-slides";
import { buildDirectionsUrl } from "../../lib/maps-link";
import { CHANNEL_WHATSAPP } from "../../lib/channel-icons";


// THE PLACE SCREEN'S BUTTONS (Pato, 2026-12-09, MESITA-6568: "just the 4
// buttons on top and then below my 3 buttons, not dancing. use buttons."):
//
//   [ Like ] [ Maps ] [ Contact ] [ Share ]              dark grey, glyph over label
//   [            Credits            MX$120 ]              pinned, only with credit here
//   [ Reserve ] [ Buy Credits ] [ Bid Credits ]          pinned, solid buttons
//
// Row 1 is always four tiles. Upgrade left it for the ⋯ menu (MESITA-6568;
// a fifth tile from MESITA-3200). Like is the heart (MESITA-2521); once liked
// only the heart turns red (MESITA-2635). Maps opens Google Maps routing to
// the place (MESITA-2619).
//
// Row 2 draws each button only where it works: Reserve where the place takes
// bookings, Buy Credits while it sells vouchers, Bid Credits where the place
// read's `bids` is true. With none of them there is no row. Nothing moves:
// the rotating Offers tile and its "Off" pill are gone (MESITA-6546, 6568).
//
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
/** Row 1: four grey tiles, 8px apart, Like · Maps · Contact · Share
 *  (MESITA-6568: Upgrade moved to the ⋯ menu; five from MESITA-3426). */
export const PROFILE_TILES_ROW_CLASS = "grid grid-cols-4 gap-2";
/** A tile's box: 52px, the glyph over the label (MESITA-3426: five a row is
 *  ~59px wide on a 360px phone, too narrow for them side by side). It was
 *  40px with the glyph beside the label (MESITA-3421, MESITA-3423) and 56px
 *  glyph-over-label before that. */
export const PROFILE_TILE_BOX_CLASS =
  "flex h-13 min-w-0 flex-col items-center justify-center gap-1 rounded-lg px-1";
/** Row 2, pinned: Reserve · Buy Credits · Bid Credits, thirds (MESITA-6565;
 *  Reserve · Offers halves from MESITA-4169). Credits is its own long row above. */
export const PROFILE_MESITA_ROW_CLASS = "grid grid-cols-3 gap-2";

/** The tiles' ink: dark grey, not black (MESITA-5157). */
const TILE_INK = "bg-[#3a3a3a] text-paper";

/** A Mesita tile's box: the grey tile's own (MESITA-3419, MESITA-3421). */
export const PROFILE_MESITA_TILE_BOX_CLASS = PROFILE_TILE_BOX_CLASS;

// THE CREDITS ROW'S OWN COLOUR (MESITA-6380: "its own colour so it is the
// first thing the eye lands on"): the whole 52px row in Mesita pink
// (brand-pink-text, #e10069, white words at 4.77:1), the glyph at the left
// and the words beside it. It was a grey tile with a white amount box
// (MESITA-5247, MESITA-5284).
const CREDITS_ROW =
  "w-full flex-row justify-start gap-3 bg-[#e10069] px-3 text-white transition hover:opacity-90 active:scale-[0.99]";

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
  const directionsUrl = buildDirectionsUrl(place);

  return (
    <div className={cn(PROFILE_ACTIONS_CLASS, className)}>
      <div
        className={PROFILE_TILES_ROW_CLASS}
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
      </div>
    </div>
  );
}

/** THE MESITA ROW, PINNED (Pato, MESITA-3330: "the dark buttons must not be
 *  scrollable, those stuck at the top"): it rides in PlaceDetailBody's
 *  sticky block with the tab strip; the black tiles above scroll away.
 *
 *  RESERVE · BUY CREDITS · BID CREDITS (MESITA-6565, Pato 2026-12-09: "place
 *  profile must contain reserve, buy credits, bid credits"; MESITA-6561 names
 *  Discount Credits' ways, MESITA-6548 their colours): solid buttons, equal
 *  parts of the row, the glyph beside the word. Reserve is red, shown where
 *  the place takes bookings (or the guest holds a table here: then it says
 *  Booking or Booked and the time). Buy Credits is green, shown while the
 *  place sells vouchers; it opens the Offers page. Bid Credits is blue,
 *  shown only where the place read's `bids` is true (the `bids` flag on and
 *  the place taking bids, MESITA-6568). With none of the three the row is not
 *  drawn: no empty row. It was Reserve · Offers, dark tiles with a moving coloured
 *  box inside (MESITA-4159 to MESITA-6374), and an Off tile for a missing
 *  one (MESITA-3583). */
export function MesitaActions({
  place,
  actions,
}: {
  place: PlaceDetail;
  actions?: PlaceActions;
}) {
  const row = mesitaRowState(place, actions?.vouchersLoading === true);
  const onReserve = actions?.onReserve;
  const onOpenRewards = actions?.onOpenRewards;
  const reservation = actions?.reservation ?? null;
  const showReserve = Boolean(reservation) || row.reserve.works;
  const showBuy = row.offers.works || row.offers.loading;
  const lead = row.offers.slides[0];
  const onBuy = row.offers.works && onOpenRewards ? () => onOpenRewards(lead?.section ?? "prepayment") : undefined;
  const onBid = actions?.onBidCredits;
  // Coming soon (MESITA-6839): drawn everywhere, tagged with the given words.
  const bidsSoon = actions?.bidsSoon;
  const showBid = place.bids === true || Boolean(bidsSoon);
  const count = (showReserve ? 1 : 0) + (showBuy ? 1 : 0) + (showBid ? 1 : 0);
  // CREDITS, ITS OWN LONG ROW, ONLY WITH CREDIT HERE (MESITA-5157).
  const credit = place.money?.balance?.spendable_cents ?? 0;
  return (
    <div className="flex flex-col gap-2">
    {credit > 0 ? <CreditsTile place={place} onOpen={actions?.onOpenCredits} mark={needsApp(actions, "credits")} /> : null}
    {count > 0 ? (
    <div
      className={cn("grid gap-2", count === 3 ? "grid-cols-3" : count === 2 ? "grid-cols-2" : "grid-cols-1")}
      data-profile-actions="mesita"
    >
      {showReserve ? (
        <MoneyButton
          Icon={reservation ? (reservation.confirmed ? Check : CalendarCheck) : CalendarCheck}
          word={reservation ? `${reservation.confirmed ? "Booked" : "Booking"} ${reservation.time}`.trim() : "Reserve"}
          tone={actions?.inkButtons ? INK_BUTTON : RESERVE_BUTTON}
          onClick={onReserve ?? reservation?.onOpen}
          ariaLabel={
            reservation
              ? `Your table here: ${reservation.confirmed ? "Booked" : "Booking"}, ${reservation.weekday} ${reservation.date}${reservation.time ? `, ${reservation.time}` : ""}. Opens Reserve.`
              : "Reserve a table"
          }
          mark={!reservation && needsApp(actions, "reserve")}
          data="reserve"
        />
      ) : null}
      {showBuy ? (
        <MoneyButton
          Icon={Tag}
          word="Buy Credits"
          tone={actions?.inkButtons ? INK_BUTTON : BUY_BUTTON}
          onClick={onBuy}
          ariaLabel={row.offers.loading ? "Buy Credits, loading" : offersLabel(place.name, row.offers.slides)}
          mark={needsApp(actions, "offers")}
          data="buy"
        />
      ) : null}
      {showBid ? (
        <MoneyButton
          Icon={HandCoins}
          word="Bid Credits"
          tone={BID_BUTTON}
          onClick={onBid}
          ariaLabel={bidsSoon ? `Bid Credits, ${bidsSoon}` : "Bid Credits: name an amount and let places compete with a bonus"}
          mark={!bidsSoon && needsApp(actions, "bid")}
          tag={bidsSoon}
          data="bid"
        />
      ) : null}
    </div>
    ) : null}
    {/* ONCE, UNDER THE ROW (MESITA-6437): the web says where the marked
        tiles go. Only under a drawn row or Credits tile, so a place with
        neither shows no lone line (MESITA-6568). */}
    {(count > 0 || credit > 0) && actions?.needsApp && actions.needsApp.keys.length > 0 && actions.needsApp.note ? (
      <p className="text-muted-foreground flex items-center justify-center gap-1 text-xs" data-needs-app-note>
        <Smartphone className="h-3 w-3 shrink-0" strokeWidth={2.25} aria-hidden />
        <span>{actions.needsApp.note}</span>
      </p>
    ) : null}
    </div>
  );
}

/** The three colours (MESITA-6548): Reserve red, Buy Credits green, Bid
 *  Credits blue. */
const RESERVE_BUTTON = "bg-[#DA3743] text-white";
// Stripe Link green, the offers' one green (MESITA-4210).
const BUY_BUTTON = "bg-[#00D66F] text-neutral-950";
const BID_BUTTON = "bg-[#2563EB] text-white";
/** Reserve and Buy Credits where the host asks for ink (MESITA-6918). */
const INK_BUTTON = "bg-[#141414] text-white";

/** One of the row's solid buttons: 52px, the glyph beside the word. */
function MoneyButton({
  Icon,
  word,
  tone,
  onClick,
  ariaLabel,
  mark,
  tag,
  data,
}: {
  Icon: LucideIcon;
  word: string;
  tone: string;
  onClick?: () => void;
  ariaLabel: string;
  mark: boolean;
  /** A small white tag on the top edge, "Coming soon" (MESITA-6839). */
  tag?: string;
  data: string;
}) {
  return (
    <button
      type="button"
      {...(onClick ? { onClick } : inertButtonProps(false))}
      aria-label={ariaLabel}
      data-money-button={data}
      className={cn(
        "relative flex h-13 min-w-0 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-bold whitespace-nowrap transition hover:opacity-90 active:scale-[0.99]",
        tone,
      )}
    >
      {mark ? <NeedsAppMark /> : null}
      {tag ? (
        <span
          aria-hidden
          data-soon-tag
          className="pointer-events-none absolute -top-2 right-1.5 rounded-full border border-[#2563EB] bg-white px-1.5 text-[10px] leading-4 font-bold text-[#2563EB]"
        >
          {tag}
        </span>
      ) : null}
      <Icon className={MESITA_TILE_ICON} strokeWidth={2.25} aria-hidden />
      <span className="truncate">{word}</span>
    </button>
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
      aria-label={`${here}.${bonus ? ` ${bonus}.` : ""} Opens Credits.`}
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
