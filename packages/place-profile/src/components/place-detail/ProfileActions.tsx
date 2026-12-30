"use client";

import {
  CalendarCheck,
  Check,
  Heart,
  LayoutGrid,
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
import { capabilityOn } from "../../capabilities";
import { cn } from "../../lib/cn";
import { usePlaceProfileLocale, usePlaceProfileT } from "../../i18n";
import { mesitaRowState, prepayPct } from "../../lib/mesita-row";
import { DEFAULT_CURRENCY } from "../../lib/money";
import { creditsRow } from "../../lib/credits-row";
import { TEN_MIN, useTenMinuteClock } from "./ten-minute-clock";
import { bonusPctWords } from "../../lib/offers";
import { buildDirectionsUrl } from "../../lib/maps-link";
import { CHANNEL_WHATSAPP } from "../../lib/channel-icons";


// THE PLACE SCREEN'S BUTTONS (Pato, 2026-12-09, MESITA-6568: "just the 4
// buttons on top and then below my 3 buttons, not dancing. use buttons."):
//
//   [ Like ] [ Maps ] [ Contact ] [ Share ] [ More ]     dark grey, glyph over label
//   [            Credits            MX$120 ]              pinned, only with credit here
//   [ Reserve ]                                          pinned, solid buttons
//   [ Prepay (+10%) ]                                   or [ Bid (+30%) ], blue
//
// More is the fifth tile (Pato, 2026-12-28, MESITA-8120: "never put the ...
// always simply put the more"; it said Claim since MESITA-7221). It opens the
// place's menu: claim, upgrade, report. Its icon is never three dots. Like is the heart (MESITA-2521); once liked
// only the heart turns red (MESITA-2635). Maps opens Google Maps routing to
// the place (MESITA-2619).
//
// Row 2 draws each button only where it works: Reserve where the place takes
// bookings, Prepay while it sells vouchers or takes a bid now (the host's
// `actions.takesBids`, its bids read's answer). With neither there is no row. Bid has no button of its own (Pato,
// 2026-12-23, MESITA-7775): it is the third choice on the page Prepay
// opens, after the vouchers. Where the place sells no voucher and takes
// bids the one button is the bid's, "Bid" with "+30%" in the bid's blue, and
// opens the same page. Nothing moves:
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
 *  block; ONE GAP EVERY WAY, Pato, MESITA-2823). */
export const PROFILE_ACTIONS_CLASS = "flex flex-col gap-2";
/** Row 1: the grey tiles in equal parts, 8px apart, Like · Maps · Contact ·
 *  Share · More (MESITA-8120). */
export const PROFILE_TILES_ROW_CLASS = "grid auto-cols-fr grid-flow-col gap-2";
/** A tile's box: 52px, the glyph over the label (MESITA-3426: five a row is
 *  ~59px wide on a 360px phone, too narrow for them side by side). It was
 *  40px with the glyph beside the label (MESITA-3421, MESITA-3423) and 56px
 *  glyph-over-label before that. */
export const PROFILE_TILE_BOX_CLASS =
  "flex h-13 min-w-0 flex-col items-center justify-center gap-1 rounded-ds-lg px-1";
/** Row 2's bones, pinned: Reserve over the bonus button (MESITA-7673; was halves, MESITA-7101). */
export const PROFILE_MESITA_ROW_CLASS = "flex flex-col gap-2";

/** The tiles' ink: the system's ink, as the phone's tiles (MESITA-7618; was
 *  #3a3a3a dark grey, MESITA-5157). */
const TILE_INK = "bg-ds-ink text-ds-on-dark";

// THE CREDITS ROW'S OWN COLOUR (MESITA-6380: "its own colour so it is the
// first thing the eye lands on"): the whole 52px row in Mesita pink
// (brand-pink-text, #e10069, white words at 4.77:1), the glyph at the left
// and the words beside it. It was a grey tile with a white amount box
// (MESITA-5247, MESITA-5284).
const CREDITS_ROW =
  "w-full flex-row justify-start gap-3 bg-ds-pink-600 px-3 text-ds-on-dark transition hover:opacity-90 active:scale-[0.99]";

// The grey tile every row-1 button wears: dark ink, white words.
const tileBtn = cn(
  PROFILE_TILE_BOX_CLASS,
  TILE_INK + " hover:opacity-90 text-ds-caption-1 font-semibold transition active:scale-[0.99]",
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
  const t = usePlaceProfileT();
  const hasWhatsApp = Boolean(place.channels.whatsapp_url);
  const saved = actions?.saved === true;
  const onSave = actions?.onSave;
  const onContact = actions?.onContact;
  const onShare = actions?.onShare;
  const onMore = actions?.onMore;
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
          label={saved ? t("wordLiked") : t("wordLike")}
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
          iconClassName={cn(saved && "fill-destructive text-ds-on-dark")}
        />
        <ActionTile
          // The folded map again (Pato, MESITA-2669: "MAYBE for directions do
          // use a map"), first worn in MESITA-2649. The car (MESITA-2640,
          // MESITA-2668), Signpost (MESITA-2638), Route (MESITA-2635) and the
          // paper plane each lived a night. Imported as MapIcon so it never
          // shadows the global Map.
          Icon={MapIcon}
          label={t("wordMaps")}
          live={Boolean(onOpenLink)}
          onClick={onOpenLink ? () => onOpenLink(directionsUrl) : undefined}
          ariaLabel={t("wordDirections")}
          dataDirectionsUrl={directionsUrl}
        />
        <ActionTile
          label={t("wordContact")}
          live={Boolean(onContact)}
          onClick={onContact}
          ariaLabel={t("wordContact")}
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
          label={t("wordShare")}
          live={Boolean(onShare)}
          onClick={onShare}
          ariaLabel={t("wordShare")}
        />
        {/* A place with no menu (Google's alone) has no More: the row is four. */}
        {actions?.moreHidden ? null : (
          <ActionTile Icon={LayoutGrid} label={t("wordMore")} live={Boolean(onMore)} onClick={onMore} ariaLabel={t("wordMoreOptions")} dialog />
        )}
      </div>
    </div>
  );
}

/** THE MESITA ROW, PINNED (Pato, MESITA-3330: "the dark buttons must not be
 *  scrollable, those stuck at the top"): it rides in PlaceDetailBody's
 *  sticky block with the tab strip; the black tiles above scroll away.
 *
 *  RESERVE, THEN PREPAY UNDER IT (Pato, 2026-12-22, MESITA-7673;
 *  MESITA-7659 put it in place of the Buy Credits button). Reserve is black,
 *  the row's full width, shown where the place takes bookings (or the guest
 *  holds a table here: then it says Booking or Booked and the time). Directly
 *  under it, with its width, height, corner and gap, "Prepay" and a small
 *  tag with the percent, "+10%", green with dark words (Pato, 2026-12-30,
 *  MESITA-8176: the action first; it said "+10% Buy Bonus"). The tag is the
 *  highest bonus among the vouchers on sale here, and the button
 *  opens the buy page; where the place sells none and takes a bid now (the
 *  host's `actions.takesBids`, never the place read's looser `bids`), it
 *  shows the bonus a bid starts at (`bid_pct`) and says Bid, blue with
 *  white words, since that number is a bid's and Bid is that page's choice
 *  (MESITA-7775; the blue Bid button beside it went). With
 *  neither button nothing is drawn. */
export function MesitaActions({
  place,
  actions,
}: {
  place: PlaceDetail;
  actions?: PlaceActions;
}) {
  const t = usePlaceProfileT();
  const locale = usePlaceProfileLocale();
  const row = mesitaRowState(place, actions?.vouchersLoading === true, locale);
  const onReserve = actions?.onReserve;
  const onOpenRewards = actions?.onOpenRewards;
  // MESITA-7700: with Reservations or Payments off nothing of it is drawn,
  // a held table and the guest's credit included (they return with the switch).
  const reservationsOn = capabilityOn(place, "reservations");
  const paymentsOn = capabilityOn(place, "payments");
  const reservation = reservationsOn ? (actions?.reservation ?? null) : null;
  const showReserve = Boolean(reservation) || row.reserve.works;
  const lead = row.offers.slides[0];
  const voucherPct = prepayPct(place);
  const bidPct = paymentsOn && actions?.takesBids === true && typeof place.bid_pct === "number" && place.bid_pct > 0 ? Math.round(place.bid_pct) : 0;
  const buyPct = voucherPct > 0 ? voucherPct : bidPct;
  const fromBid = voucherPct <= 0 && bidPct > 0;
  const onBuy = buyPct > 0 && onOpenRewards ? () => onOpenRewards(lead?.section ?? "prepayment") : undefined;
  const count = (showReserve ? 1 : 0) + (buyPct > 0 ? 1 : 0);
  // CREDITS, ITS OWN LONG ROW, ONLY WITH CREDIT HERE (MESITA-5157).
  const credit = paymentsOn ? (place.money?.balance?.spendable_cents ?? 0) : 0;
  return (
    <div className="flex flex-col gap-2">
    {credit > 0 ? <CreditsTile place={place} onOpen={actions?.onOpenCredits} mark={needsApp(actions, "credits")} /> : null}
    {count > 0 ? (
    <div className="flex flex-col gap-2" data-profile-actions="mesita">
      {showReserve ? (
        <MoneyButton
          Icon={reservation ? (reservation.confirmed ? Check : CalendarCheck) : CalendarCheck}
          word={reservation ? `${reservation.confirmed ? t("wordBooked") : t("wordBooking")} ${reservation.time}`.trim() : t("wordReserve")}
          tone={RESERVE_BUTTON}
          onClick={onReserve ?? reservation?.onOpen}
          ariaLabel={
            reservation
              ? t("wordYourTable", { state: reservation.confirmed ? t("wordBooked") : t("wordBooking"), when: `${reservation.weekday} ${reservation.date}${reservation.time ? `, ${reservation.time}` : ""}` })
              : t("wordReserveATable")
          }
          mark={!reservation && needsApp(actions, "reserve")}
          data="reserve"
        />
      ) : null}
      {buyPct > 0 ? (
        <div className="grid grid-cols-1 gap-2" data-bonus-strip>
          <BonusButton
            pct={buyPct}
            word={t(fromBid ? "wordBid" : "wordPrepay")}
            tone={fromBid ? BID_BUTTON : BUY_BUTTON}
            tagInk={fromBid ? "text-ds-bid-credits-ink" : "text-ds-buy-credits-ink"}
            onClick={onBuy}
            ariaLabel={t(fromBid ? "wordBidAtSpoken" : "wordPrepayAtSpoken", { place: place.name, pct: buyPct })}
            mark={needsApp(actions, "offers")}
            data={fromBid ? "bid" : "buy"}
          />
        </div>
      ) : null}
    </div>
    ) : null}
    {/* ONCE, UNDER THE ROW (MESITA-6437): the web says where the marked
        tiles go. Only under a drawn row or Credits tile, so a place with
        neither shows no lone line (MESITA-6568). */}
    {(count > 0 || credit > 0) && actions?.needsApp && actions.needsApp.keys.length > 0 && actions.needsApp.note ? (
      <p className="text-muted-foreground flex items-center justify-center gap-1 text-ds-caption-1" data-needs-app-note>
        <Smartphone className="h-3 w-3 shrink-0" strokeWidth={2.25} aria-hidden />
        <span>{actions.needsApp.note}</span>
      </p>
    ) : null}
    </div>
  );
}

/** The two colours (MESITA-7659, the design system's): Reserve black with
 *  white words, on the web as on the phone (Pato, 2026-12-22: "Reserve is
 *  black on these cards and on the profile"); Prepay voucher green with
 *  dark words (MESITA-7673). No app repaints them: the guest web's
 *  pink Reserve and Discounts (MESITA-7455) went with this row's redesign. */
const RESERVE_BUTTON = "bg-ds-ink text-ds-on-dark";
const BUY_BUTTON = "bg-ds-buy-credits text-ds-on-buy-credits";
/** The same button where its percent is a bid's (MESITA-7775): bid blue,
 *  white words, the design system's. */
const BID_BUTTON = "bg-ds-bid-credits text-ds-on-bid-credits";

/** THE PREPAY BUTTON (MESITA-8176), and the bid's in its blue: Reserve's 52px,
 *  corner and type, the word first, then the percent in a small white tag. */
function BonusButton({
  pct,
  word,
  tone,
  tagInk,
  onClick,
  ariaLabel,
  mark,
  data,
}: {
  pct: number;
  word: string;
  tone: string;
  /** The tag's words: the button's own colour, dark, on white. */
  tagInk: string;
  onClick?: () => void;
  ariaLabel: string;
  mark: boolean;
  data: string;
}) {
  return (
    <button
      type="button"
      {...(onClick ? { onClick } : inertButtonProps(false))}
      aria-label={ariaLabel}
      data-bonus-button={data}
      className={cn(
        "relative flex h-13 min-w-0 items-center justify-center gap-ds-sm rounded-ds-lg px-2 text-ds-subhead font-bold whitespace-nowrap transition hover:opacity-90 active:scale-[0.99]",
        tone,
      )}
    >
      {mark ? <NeedsAppMark /> : null}
      <span className="truncate">{word}</span>
      <span className={cn("bg-ds-paper shrink-0 rounded-ds-full px-2 py-0.5 text-ds-footnote font-bold tabular-nums", tagInk)}>{bonusPctWords(pct)}</span>
    </button>
  );
}

/** One of the row's solid buttons: 52px, the glyph beside the word. */
function MoneyButton({
  Icon,
  word,
  tone,
  onClick,
  ariaLabel,
  mark,
  data,
}: {
  Icon: LucideIcon;
  word: string;
  tone: string;
  onClick?: () => void;
  ariaLabel: string;
  mark: boolean;
  data: string;
}) {
  return (
    <button
      type="button"
      {...(onClick ? { onClick } : inertButtonProps(false))}
      aria-label={ariaLabel}
      data-money-button={data}
      className={cn(
        "relative flex h-13 min-w-0 items-center justify-center gap-ds-sm rounded-ds-lg px-2 text-ds-subhead font-bold whitespace-nowrap transition hover:opacity-90 active:scale-[0.99]",
        tone,
      )}
    >
      {mark ? <NeedsAppMark /> : null}
      <Icon className={MESITA_TILE_ICON} strokeWidth={2.25} aria-hidden />
      <span className="truncate">{word}</span>
    </button>
  );
}

/** THE CREDITS ROW, a long row: the guest's
 *  spendable credit at this place, drawn only when there is some. A REASON TO
 *  COME BACK (Pato, 2026-12-08, MESITA-6380): it says "You have MX$1,150
 *  here" (the server's number) and, while a bonus is pending, "+MX$150 bonus
 *  ready at 21:30" under it, in the guest's language (lib/credits-row.ts). The
 *  Mesita row's 52px, in Mesita pink so the eye lands on it first.
 *  Tap: the Loyalty Card. */
function CreditsTile({ place, onOpen, mark = false }: { place: PlaceDetail; onOpen?: () => void; mark?: boolean }) {
  const t = usePlaceProfileT();
  // The bonus time is the device's clock: null on the server render, so the
  // second line arrives with the client and never shows the server's time.
  const clock = useTenMinuteClock();
  const row = creditsRow(
    place.money?.balance,
    place.money?.currency || place.currency || DEFAULT_CURRENCY,
    // The same ten-minute step as the phone's offer row, so both show one time.
    clock === null ? null : clock * TEN_MIN,
  );
  if (!row) return null;
  const here = t(row.here.key, row.here.values);
  const bonus = row.bonus ? t(row.bonus.key, row.bonus.values) : null;
  return (
    <button
      type="button"
      {...(onOpen ? { onClick: onOpen } : inertButtonProps(false))}
      aria-label={t("wordOpensCredits", { here: bonus ? `${here}. ${bonus}` : here })}
      data-profile-actions="credits"
      className={cn(PROFILE_TILE_BOX_CLASS, CREDITS_ROW, mark && "relative")}
    >
      {mark ? <NeedsAppMark /> : null}
      <Wallet className={MESITA_TILE_ICON} strokeWidth={2.25} aria-hidden />
      <span className="flex min-w-0 flex-1 flex-col items-start justify-center text-left">
        <span className="truncate text-ds-callout leading-tight font-bold tabular-nums">{here}</span>
        {bonus ? <span className="truncate text-ds-caption-1 leading-tight font-semibold tabular-nums opacity-90">{bonus}</span> : null}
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
