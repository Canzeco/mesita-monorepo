import type { MouseEvent, ReactNode } from "react";

import type { PlaceDetail, VoucherKey } from "./place-detail";
import type { PayCards } from "./pay-cards";
import type { RewardsSection } from "./rewards-section";

export type { RewardsSection };

export type PlaceMenuItem = PlaceDetail["products"]["menu"][number];

/** One line of the Offers page's basket (MESITA-3841): a voucher and how many. */
export type VoucherBasketItem = {
  voucher: VoucherKey;
  qty: number;
  /** MESITA-5134: one unit's price and credit as the guest saw them (the
   *  catalog line); the buy door answers 409 `price_changed` when they are
   *  not today's, or absent. */
  expected_cents?: { price_cents: number; credit_cents: number };
};
/** How a voucher buy ended (MESITA-4224): the ticket moves to Credits on
 *  "paid" or "processing" and stays on Pay to try again on "failed" (the
 *  host already said why). */
/** `full` (MESITA-4923): the place cannot issue this much credit; not charged. */
/** MESITA-5134: `welcome_first` (Small asked while this guest's Welcome
 *  here is unused), `price_changed` (the catalog moved since the page drew
 *  it) and `bank_declined` (the bank check failed or was abandoned) keep the
 *  basket and leave one line on the page; the host reloads the offer. */
/** MESITA-5760: `daily_limit` (the guest's voucher purchases reached the
 *  limit; nothing was charged) leaves the catalog's `dailyLimit` line.
 *  MESITA-5896: the host hands over the refusal's `retry_at` with it, and the
 *  line says when buying opens again (lib/limit-reopen.ts). */
export type VoucherBuyOutcome =
  | "paid"
  | "processing"
  | "failed"
  | "full"
  | "welcome_first"
  | "price_changed"
  | "bank_declined"
  | "daily_limit"
  | { kind: "daily_limit"; retryAt: string | null };

/** The profile is on screen before Mesita holds it — a Google-only card the
 *  guest opened (MESITA-2307). While the create runs a Creating fact leads
 *  the facts row (MESITA-2679); a refusal says why at the top of Overview. */
export type PlaceCreatingView = {
  error: string | null;
  /** Runs the create again after a refusal; absent, the panel only says why. */
  onRetry?: () => void;
};

/** Optional member actions. A missing callback renders the control and does
 *  not run it. The consumer passes the live ones; admin passes none. */
export type PlaceActions = {
  onSave?: () => void;
  saved?: boolean;
  onContact?: () => void;
  onShare?: () => void;
  /** The top bar's three dots: a menu of the place's actions, Report last
   *  (MESITA-2692; they opened Report alone, MESITA-2684). */
  onMore?: () => void;
  onReserve?: () => void;
  /** The guest's live reservation here (MESITA-3640): a guest holds at most
   *  one per place. Since MESITA-4404 it takes the Reserve tile's place, red,
   *  Booking or Booked; a tap runs `onReserve` (`onOpen` without one).
   *  `when` ("Fri 13 Nov · 21:00") and `status` ("Confirmed", "Booking…")
   *  are the host's words. Absent or null: the Reserve tile. */
  reservation?: { when: string; status: string; confirmed: boolean; onOpen: () => void } | null;
  /** The fifth tile, Upgrade (MESITA-3200): opens the host's sheet (MESITA-3201). */
  onBoost?: () => void;
  /** FOUR TILES, NOT FIVE (Pato, 2026-12-04, MESITA-5669: once a place is
   *  claimed "the Upgrade button disappears for everyone else, so the place
   *  page shows four buttons instead of five"). False leaves the Upgrade
   *  tile out and the row is four equal columns; absent or true is the five.
   *  The host decides who sees it; the skeleton keeps five. */
  showUpgrade?: boolean;
  onOpenMenu?: (menu: PlaceMenuItem) => void;
  onOpenLink?: (url: string) => void;
  /** The Offers page's Pay (MESITA-3303; a basket since MESITA-3841; in the
   *  page since MESITA-4065): pays the guest's selection with the card the
   *  page drew as selected, one charge for all, on the place's account. No
   *  second sheet. `cardId` null: no usable card, the host opens its card
   *  sheet. Absent, the button is inert (admin's preview). Resolves with how
   *  it ended (MESITA-4224); a host that returns nothing leaves the sheet open. */
  onBuyVoucher?: (items: VoucherBasketItem[], cardId: string | null) => void | Promise<VoucherBuyOutcome>;
  /** offer_sheet_opened (MESITA-4375): a voucher's first + on the Offers shop (MESITA-4647);
   *  `savedCard` says a usable saved card was ready. Fire-and-forget. */
  onOfferOpened?: (voucher: VoucherKey, savedCard: boolean) => void;
  /** The Offers shop's receipt Done (MESITA-4647): the host returns where
   *  Offers was opened from. Absent, Done shows the list again. */
  onOffersDone?: () => void;
  /** A voucher of the basket being paid; while set the button reads Paying…
   *  and the card rows and steppers are locked. */
  buyingVoucher?: VoucherKey | null;
  /** The guest's saved cards for the Offers page's "Pay with" (MESITA-4065).
   *  Absent: signed out or a host with no cards; no "Pay with" is drawn. */
  payCards?: PayCards;
  /** The card a Pay charges (the host remembers the last one used). */
  payCardId?: string | null;
  onSelectPayCard?: (id: string) => void;
  /** "Add a card": the host's Add a card modal (MESITA-4398); the ticket
   *  stays on its Pay step and the new card becomes the selected one. */
  onAddPayCard?: (voucher?: VoucherKey) => void;
  /** Retry after the card list failed to load. */
  onRetryPayCards?: () => void;
  /** The Rewards sheet opened: the host refreshes `place.money` (the offer and
   *  the guest's credit) from consumer-vouchers-list. */
  onLoadVouchers?: () => void;
  /** The host's list-vouchers read has not answered yet (MESITA-3388): the
   *  Rewards rows keep their colour and show a bone where Buy goes. */
  vouchersLoading?: boolean;
  /** The Social tab's body (MESITA-3417): this place's activity, read and
   *  drawn by the host; called only while the tab is open. Absent (admin's
   *  Preview, a Google-only card), the tab shows an empty screen. */
  renderSocial?: () => ReactNode;
  /** The Offers tile's voucher slides (MESITA-3412, MESITA-4151): open the
   *  host's Offers page at a section. Absent, the tile is inert (admin's preview). */
  onOpenRewards?: (section: RewardsSection) => void;
  /** The Credits box (MESITA-5142): opens the guest's Loyalty Card at this
   *  place; signed out, the host's sign gate. Absent, the box is inert
   *  (admin's preview). */
  onOpenCredits?: () => void;
  /** The grey Welcome row that names what the guest still lacks
   *  (MESITA-5785): opens the host's Me › Welcome list (web `/me/welcome`,
   *  the phone's Welcome screen). The package knows no route. Absent, the
   *  row says the same words and is not a link. */
  onOpenWelcome?: () => void;
  /** The Offers tile's Pay slide (MESITA-3352, MESITA-4151): opens the
   *  host's Pay page. Absent, that slide is inert (admin's preview). */
  onPay?: () => void;
};

export function inertButtonProps(live: boolean): {
  tabIndex?: -1;
  "aria-disabled"?: true;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
} {
  if (live) return {};
  return {
    tabIndex: -1,
    "aria-disabled": true,
    onClick: (event) => event.preventDefault(),
  };
}
