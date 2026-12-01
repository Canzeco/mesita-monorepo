"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Wallet, Clock, ChevronDown, CircleCheck, CreditCard, Crown, Info, Lock, Minus, PartyPopper, Plus, Store, Ticket, X, type LucideIcon } from "lucide-react";
import { isCardExpired, type PayCards } from "../../pay-cards";

import type { PlaceActions, VoucherBasketItem } from "../../actions";
import { cn } from "../../lib/cn";
import { CREDIT_RULES, CREDITS_FOOTER, IN_PERSON } from "../../lib/credits-help";
import { bonusAfterSec, bonusLandsWords, bonusWaitWords, OFFERS_PAGE_TONE, prepayRowWords, VOUCHER_TONE } from "../../lib/offers";
import { MONEY_VOUCHER_KEYS, moneyState, type MoneyVoucherKey, NOT_YET_SELLABLE, type VoucherReason } from "../../money-state";
import type { PlaceDetail, VoucherCatalogLine } from "../../place-detail";
import { usePlaceProfileT } from "../../i18n";

// THE VOUCHERS TAB IS SIX DIGITAL PRODUCTS IN ONE VERTICAL LIST (Pato,
// MESITA-3309: "Make the Vouchers graphics. It must look like 6 digital
// products"; then MESITA-3310, with the two shelves scrolling sideways:
// "Make the vouchers vertical, not scrollable horizontally. Just a list of
// 6 items vertical"). The six vouchers are one catalog on the server
// (VOUCHER_CATALOG, MESITA-3302) and the six cards Business › Payments draws
// (MESITA-3298): Standard MX$200 · MX$1,000 · MX$5,000 and VIP, each with the same mark and colour on both sides (one mark
// everywhere). A guest sees them as A CATALOG (Pato, MESITA-3323: "make a
// catalog, like it must feel e commerce like products"; MESITA-3326: "use
// vertical list catalog with e-commerce vibes here. Not 2*3 but 1*6"): six
// full-width product cards stacked down the page (the 2×3 grid lasted an
// hour; MESITA-3310's card of rows read boring), specials first: each card
// a square face on the left, the mark big on its colour with the bonus in
// a corner, and on the right the price as the product's name, the credit it
// buys in one objective line (Pato: "be super objective"), the condition,
// how many a guest can have (MESITA-3328, Pato: "mention the inventory,
// like one or renews each visit"), and Buy or the tag. SPECIALS FIRST
// (MESITA-3328, Pato: "Welcome, Instagram, VIP, normal shit then"). The
// titles are Title Case, Pato's spelling (MESITA-3328: "Pre-Payment
// Promos", "Payment Promos"), over the screen's sentence
// case. THE STANDARD THREE SHARE ONE MARK AND ONE COLOUR, the
// wallet on emerald (MESITA-3326, Pato: "the standard deals/promos must
// have the same icon and the same color"); VIP keeps its own. Under the title, one
// line reads "Pay $X · Get $Y"; the (i) says what the guest paid is ready at
// once and the bonus 3 hours later, every voucher (MESITA-4214; one hour for
// all of it from MESITA-3323).
// PREPAYMENTS ONLY (Pato, 2026-11-15, MESITA-4062: "remove payments from the
// prepayments page. it is confusing. just leave prepayments offerings
// there"): the Payments card is gone. Nothing scrolls sideways.
//
// Every row is always there, so the tab never reads as empty and never
// pretends: a voucher this place sells is lit and carries Buy (MESITA-3303),
// and one it does not (the owner's switch off, no Stripe account, not
// sellable by any wave yet, sales paused, or Welcome already had) is dimmed
// with one tag. The server decides which is which: `place.money.sell` from
// consumer-web-list-vouchers (moneyState's twin plus the kill switch and
// Welcome-once); a read with no `sell` (an older EF, a Google-only card)
// falls back to moneyState alone, with nothing for sale. The numbers on a
// row are the server's catalog when the read carries one, else the copy
// here; this file formats cents and never adds. The guest's credit here
// leads the tab when they have any; the TestBand leads everything while
// Stripe is in test mode.
//
// decision: the marks carry colour on an achromatic screen (MESITA-2636): a
// voucher is a product with its own face, as a brand's logo is, and the same
// face the owner sees on Payments.

//
// A LIST LIKE INKIND'S (Pato, MESITA-3397, with inKind's "Load your wallet"
// screen: "more like this"; MESITA-3397 before it: "make the text clearer,
// Pay X, Get Y. easy peasy."): one card of rows split by hairlines, each row
// a radio, the deal in one line, "Pay MX$100, Get MX$130", the name and the
// limit small under it, and the bonus as a green pill on the right. ONE Buy
// under the card buys the chosen row; the first row for sale starts chosen.
// The coloured product faces of MESITA-3347 went: the screen is the list.

//
// PREPAYMENT OFFERS (MESITA-3446): the vouchers as cards that swipe
// sideways (snap), specials first; each card
// is the name and its bonus pill, Pay over Get with Get big in green, the
// limit, and its own Buy. The radio list and its one Buy went. A voucher not
// for sale keeps its card, dimmed outside test mode, its tag where Buy goes.

type Product = {
  key: MoneyVoucherKey;
  /** The product's name, small under the deal. */
  name: string;
  /** The condition, when the voucher has one. */
  when?: string;
  /** How many a guest can have (Pato, MESITA-3328: "mention the inventory"). */
  limit: string;
  /** The card's title in a three-across row (MESITA-3451). */
  short: string;
  /** The card's limit in a three-across row. */
  brief: string;
};

// SMALL, MEDIUM AND BIG VOUCHER SINCE MESITA-3452 (Pato: "rename the other
// packages to small voucher, medium voucher, big voucher ... welcome
// voucher"); Standard, Standard Medium, Standard Large before.
// THE STANDARD THREE ARE NAMED, NOT PRICED (Pato, MESITA-3362): the deal
// line carries the amounts.
const STANDARD: Product[] = [
  // SMALL · MEDIUM · BIG (Pato, 2026-11-15, MESITA-4056): MX$200 +10%,
  // MX$500 +20% (the voucher_5000 key), MX$1,000 +30%. EACH KEY ITS PRICE
  // (Pato, 2026-11-16, MESITA-4152): Small MX$200 +10%, Medium MX$1,000 +20%
  // (voucher_1000), Big MX$5,000 +30% (voucher_5000). THE FULL NAME ON
  // EVERY ROW (Pato, 2026-11-23, MESITA-4737: "call them Small Voucher,
  // Medium Voucher, Big Voucher"): `short` reads the same as `name` now.
  // SMALL · MEDIUM · BIG BONUS FOR THE GUEST (Pato, 2026-11-24, MESITA-4875:
  // "voucher is confusing"); Business keeps Voucher.
  // THE ROW SAYS THE SIZE, THE BADGE SAYS BONUS (Pato, 2026-11-28,
  // MESITA-5133: "use (Welcome) (Small) (Medium) (Big). mention word bonus
  // in the percentage"): `short` is the row's name, Welcome · Small · Medium ·
  // Big; `name` keeps "Small Bonus" for a receipt line and a spoken label,
  // where no badge stands beside it.
  // ONE PACKAGE FOR EVERY PLACE (MESITA-5134): the numbers are the server's
  // catalog lines only (Small MX$100, Medium MX$1,000, Big MX$10,000 today);
  // no row carries a price or a bonus of its own, so a stale copy can never
  // show an old one. Big is one per purchase.
  // EVERY ROW SAYS ITS RULE, THE SAME WORD (Pato, 2026-11-30, MESITA-5254:
  // "the subtitle must repeat: Only one. Unlimited. Unlimited. Unlimited ...
  // express that small medium and big are unlimited"): a guest can buy these
  // again and again. The basket's caps (BASKET_MAX) are the server's and
  // stay; "As many as you like" and "One Big per purchase" before.
  // STOCK, SAID AS STOCK (Pato, 2026-11-30, MESITA-5291: "Unlimited items or
  // stock for it to be clearer"): "Unlimited stock"; "Unlimited" before.
  // NOT UNLIMITED (Pato, 2026-11-30, MESITA-5300: "the stock is not
  // unlimited … like it's not unlimited but we have a lot"): the row's stock
  // word is the server's (Few left · Sold out, stockWord; plenty says nothing, MESITA-5362); no
  // word when the room is unknown.
  { key: "voucher_200", name: "Small Bonus", limit: "", short: "Small", brief: "" },
  { key: "voucher_1000", name: "Medium Bonus", limit: "", short: "Medium", brief: "" },
  { key: "voucher_5000", name: "Big Bonus", limit: "", short: "Big", brief: "" },
];

// SPECIAL OFFERS: WELCOME, THEN VIP (Pato, 2026-11-22, MESITA-4645: "RETURN
// THE WELCOME BONUS. WELCOME AND THEN THE OTHER BONUSES."). Welcome is once
// per guest per place. VIP IS BACK (MESITA-4640): MESITA-4249's deal, the VIP
// class only, one each new visit.
// WELCOME IS ON SALE AGAIN AT +30% OR +60% (Pato, 2026-11-28, MESITA-5124:
// "the welcome thing is the voucher, not the visit ... Welcome Voucher (+30%
// or 60%) $100MX just one"): a cashback line from MESITA-4698 until then.
// Welcome and Small both sell (MESITA-5336; MESITA-5134 hid Small while
// Welcome sold). The numbers are the server's catalog line.
const SPECIAL: Product[] = [
  // "Only one per guest" (MESITA-5291); "Only one" (MESITA-5254) and
  // "First time here · once" before.
  { key: "voucher_welcome", name: "Welcome Bonus", limit: "Only one.", short: "Welcome", brief: "Only one per guest" },
  { key: "voucher_vip", name: "VIP", limit: "One per visit.", short: "VIP", brief: "VIP only · One per visit" },
];

/** "$1,200.00MX" from cents: always two decimals (MESITA-3767). Formatting
 *  only, never arithmetic. */
export function pesos(cents: number, currency: string): string {
  const code = currency.toUpperCase();
  const c = Math.round(cents);
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: code,
      currencyDisplay: "narrowSymbol",
      // Yen and Chilean pesos have no cents (MESITA-3923).
      minimumFractionDigits: code === "JPY" || code === "CLP" ? 0 : 2,
      maximumFractionDigits: code === "JPY" || code === "CLP" ? 0 : 2,
    }).format(c / 100).replace(/^(-?)\$(.*)$/, code === "MXN" ? "$1$$$2MX" : "$1$$$2");
  } catch {
    return `${(c / 100).toFixed(2)} ${code}`;
  }
}

/** "Not read yet": a row's number before its catalog line arrives. */
const UNREAD = "…";
/** The credit: the server's catalog line only (MESITA-5134). */
function creditValue(line: VoucherCatalogLine | undefined, currency: string): string {
  return line ? pesos(line.credit_cents, currency) : UNREAD;
}
/** The bonus tag, "+15%": the server's catalog line only (MESITA-5134). */
function bonusValue(line: VoucherCatalogLine | undefined): string {
  return line && line.price_cents > 0 ? `+${Math.round((line.bonus_cents * 100) / line.price_cents)}%` : UNREAD;
}
/** What a guest pays: the server's catalog line only (MESITA-5134). */
function priceValue(line: VoucherCatalogLine | undefined, currency: string): string {
  return line ? pesos(line.price_cents, currency) : UNREAD;
}

/** Every voucher row ends with it when its catalog line is not read yet.
 *  PAID NOW, BONUS IN 3 HOURS (Pato, 2026-11-28, MESITA-5145): what the
 *  guest pays is credit at once; the bonus lands 3 hours later. A read line
 *  says it in numbers (prepaySplitWords). */
export const READY_LINE = "Use it right away · bonus in 3 hours";

/** Under Small once this guest's Welcome here is bought. */
export const WELCOME_USED = "Welcome used";

/** One tag per state, objective: where it stands for this guest at this place. */
function tag(reason: VoucherReason | undefined): string {
  if (!reason) return "Available here";
  if (reason === "off" || reason === "needs_account" || reason === "needs_loyalty_cards" || reason === "needs_billing") return "Not at this place yet";
  if (reason === "paused") return "Paused for a moment";
  if (reason === "used") return "You had yours here";
  if (reason === "needs_visit") return "One per visit";
  return "Coming soon";
}


/** A section title on the one-screen Offers page: 16px (MESITA-3452). */
// The Panel heading's face since MESITA-4196 (16px display, as the Reserve page).
const OFFERS_TITLE_CLASS = "text-foreground text-base leading-tight font-semibold tracking-tight";

/** A card: one hairline edge, white, rounded. */
const CARD = "border-border bg-card rounded-2xl border";

/** One line of the Offers table (MESITA-5374): the name, Pay, Get, the
 *  stepper. The head line and every row share it, so the columns line up.
 *  Pay and Get are only as wide as "$5,000" / "$6,000" at 14px (MESITA-5403):
 *  wider, and a 375px phone cut "Welcome" to "Welco…". */
const OFFER_ROW = "grid grid-cols-[minmax(0,1fr)_3.25rem_3.5rem_6.5rem] items-center gap-x-1.5";

/** A voucher's face (MESITA-3466, Pato: "different colors. insta must be
 *  insta color and background. welcome must be blue. vip must be golden.
 *  standard must be black"): the card, its words, its pill and its Buy. */
type Face = {
  card: string;
  muted: string;
  /** The big bonus number's ink (green on the black cards). */
  big: string;
  buy: string;
  Mark?: LucideIcon;
};
// LIGHT FACES, BLACK WORDS (MESITA-3480, Pato: "standardize the colors, all
// the boxes must have the same black letters, thus make them lighter, and the
// standard prepayment options must be green, not black"): one ink on every
// card, a light tint per voucher, a black Buy. Solid since MESITA-3471.
const LIGHT = { muted: "text-neutral-950/60", big: "", buy: "bg-neutral-950 text-white" };
const FACES: Record<MoneyVoucherKey, Face> = (() => {
  // EVERY ROW WEARS A MARK (Pato, MESITA-3835: "either all with icons or
  // none with icons"): the sized vouchers share the ticket.
  const green: Face = { card: VOUCHER_TONE.voucher_200, ...LIGHT, Mark: Ticket };
  return {
    // The party popper tells Welcome apart; green like every offer (MESITA-4645).
    voucher_welcome: { ...green, card: VOUCHER_TONE.voucher_welcome, Mark: PartyPopper },
    voucher_200: green,
    voucher_1000: green,
    voucher_5000: green,
    // The crown tells VIP apart; green like every offer (MESITA-4640).
    voucher_vip: { ...green, card: VOUCHER_TONE.voucher_vip, Mark: Crown },
  };
})();


/** A locked offer's status line (MESITA-3502), the sheet's reason since
 *  MESITA-4224. */
type InfoStatus = { ok: boolean; text: string };

/** The black button stays clean: no MX there, only on the rows (MESITA-3499,
 *  Pato: "don't mention MX below, just on the select"). */
function noMx(v: string): string {
  return v.replace(/MX$/, "");
}

/** "$100" for "$100.00MX" (MESITA-4186): the rows' whole amounts drop the
 *  cents and the MX; an amount with cents keeps them. Formatting only. */
function whole(v: string): string {
  return noMx(v).replace(/\.00$/, "");
}

/** ALL OF IT IN 3 HOURS (Pato, 2026-11-23, MESITA-4717: "Pay X, Wait 3
 *  hours, Receive Y (you now receive all in one run)"): every voucher. The
 *  row and the button say only "Pay $X · Get $Y"; the steps say when. Your
 *  money now and the bonus later was MESITA-4214. */
const READY_IN = "bonus in 3 hr";

/** The (i)'s "Your status" line for a prepayment offer (MESITA-3502). */
function offerStatus(
  key: MoneyVoucherKey,
  can: boolean,
  lock: GuestLock,
  reason: VoucherReason | undefined,
): InfoStatus {
  // VIP ONLY (MESITA-4640): who it is for.
  if (lock === "vip") {
    // An invitation code is the only way in (MESITA-4849).
    return { ok: false, text: "For VIP guests, by invitation code." };
  }
  if (can) {
    if (key === "voucher_welcome") return { ok: true, text: "Available. Once per guest at this place." };
    if (key === "voucher_vip") return { ok: true, text: "Available. One per visit." };
    return { ok: true, text: "Available." };
  }
  if (reason === "used") return { ok: false, text: "You already had yours here." };
  // MESITA-3463: a visit is a paid bill here with a card part.
  if (reason === "needs_visit") return { ok: false, text: "One per visit. Pay a bill here by card to buy another." };
  return { ok: false, text: `${tag(reason)}.` };
}

/** The Offers page (MESITA-3412: the host's sheet off Prepay; it was the
 *  fourth tab). Prepayments only since MESITA-4062. */
type GuestLock = "vip" | null;

/** Who may buy what, once for every list of the six vouchers (VouchersPane,
 *  and the Loyalty Card's Vouchers via voucherOffers, MESITA-3822). */
function offerRules(money: PlaceDetail["money"], guest: PlaceActions["guest"]) {
  // A Google-only card or an older read has no money: every switch reads off.
  // Only `unavailable` is valid from this local call: the read strips
  // `pay_cards`, so its mesita_pay is not the server's.
  const state = moneyState(
    {
      // Loyalty Cards as the server says; an older read without it is
      // read as on, so the server's own unavailable reasons stand.
      loyalty_cards: money?.loyalty_cards !== false,
      voucher_welcome: money?.vouchers.voucher_welcome === true,
      voucher_200: money?.vouchers.voucher_200 === true,
      voucher_1000: money?.vouchers.voucher_1000 === true,
      voucher_5000: money?.vouchers.voucher_5000 === true,
      voucher_vip: money?.vouchers.voucher_vip === true,
    },
    money ? { charges_enabled: money.charges_enabled } : null,
    null,
  );
  // What sells is the server's word (`sell`, with the kill switch and
  // the guest's own limits applied); a read without it sells nothing.
  const unavailable: Partial<Record<MoneyVoucherKey, VoucherReason>> = { ...state.unavailable };
  for (const k of state.sell) {
    if (!money?.sell.includes(k)) unavailable[k] = money?.unavailable[k] ?? "needs_account";
  }
  // IN TEST MODE NOTHING IS GREYED (Pato, MESITA-3334); live mode dims a row
  // not for sale.
  const dim = money?.test_mode !== true;
  // THE GUEST'S OWN LOCK: only VIP has one.
  const guestLock = (k: MoneyVoucherKey): GuestLock => {
    // VIP only (MESITA-4640): anyone not known to be VIP sees it locked; the
    // buy door refuses a non-VIP whatever this says.
    if (k === "voucher_vip" && guest?.guestClass !== "vip") return "vip";
    return null;
  };
  // Buyable: the server sells it, in every mode (MESITA-4399: in test mode
  // MESITA-3342 let any row through, so a voucher the place switched off
  // showed Pay and no Apple Pay / Google Pay, and every buy was refused).
  // Test mode still greys nothing (`dim`).
  const buyable = (k: MoneyVoucherKey) => {
    if (guestLock(k)) return false;
    if (money?.vouchers_on_sale === false) return false;
    // Nothing of it fits in the place's room (MESITA-5300).
    if (money?.stock?.[k]?.state === "sold_out") return false;
    // A parked voucher (NOT_YET_SELLABLE, none today) is shown but stays
    // locked; the server refuses the buy (MESITA-4220).
    if (NOT_YET_SELLABLE[k]) return false;
    return unavailable[k] === undefined;
  };
  // HIDDEN · BLOCKED · AVAILABLE (Pato, 2026-11-21, MESITA-4603: "If not
  // available by the business, don't put it as offer ... never mention
  // welcome twice ... ONLY HID IT IF THE BUSINESS DON'T OFFER IT ... BUT IF
  // AVAILABLE, JUST BLOCKED"). Reverses MESITA-4220's
  // "every voucher, locked or not". Docs › Credits has the table.
  const show = (k: MoneyVoucherKey): OfferShow => {
    // PREPAY ONLY WHILE ON SALE (MESITA-5134): the server's flag; false
    // hides every voucher row (Stripe paused, or the credits limit reached).
    // SOLD OUT STAYS ON SHOW (MESITA-5300): the place sold all its credit,
    // so every row reads Sold out rather than the offers vanishing.
    if (money?.vouchers_on_sale === false && money?.vouchers_paused !== "limit") return "hidden";
    const reason = unavailable[k];
    // The place doesn't offer it (switched off, no account, Loyalty Cards
    // off, billing past due, card payments off, not yet sellable): gone.
    if (reason !== undefined && !GUEST_SIDE_REASONS.has(reason)) return "hidden";
    // Welcome is once per place: once had, it is never shown again.
    if (k === "voucher_welcome" && reason === "used") return "hidden";
    return buyable(k) ? "available" : "blocked";
  };
  // Welcome already bought here: Small says so under its deal.
  const welcomeUsed = unavailable.voucher_welcome === "used";
  // MESITA-5300: the stock word and how many fit (the basket cap otherwise).
  const soldOutAll = money?.vouchers_on_sale === false && money?.vouchers_paused === "limit";
  const stockOf = (k: MoneyVoucherKey): { state: "plenty" | "few" | "sold_out"; max_qty: number } | null =>
    soldOutAll ? { state: "sold_out", max_qty: 0 } : (money?.stock?.[k] ?? null);
  const maxQty = (k: MoneyVoucherKey) => Math.min(BASKET_MAX[k], stockOf(k)?.max_qty ?? BASKET_MAX[k]);
  return { unavailable, dim, guestLock, buyable, show, welcomeUsed, stockOf, maxQty, soldOutAll };
}

/** How a voucher stands on the Offers page for this guest (MESITA-4603). */
export type OfferShow = "hidden" | "blocked" | "available";

/** The reasons that are the guest's, or a pause, never the place's: the row
 *  stays and reads blocked. Every other reason means the place doesn't offer
 *  it, and the row is hidden (MESITA-4603). */
const GUEST_SIDE_REASONS: ReadonlySet<VoucherReason> = new Set<VoucherReason>(["used", "needs_visit", "needs_instagram", "paused"]);

/** One of the six vouchers as a row elsewhere (the Loyalty Card, MESITA-3822):
 *  the Offers page's own words, colour and rules, formatted, never added. */
export type VoucherOffer = {
  key: MoneyVoucherKey;
  /** "Small" … "VIP" (MESITA-4206; "Small Bonus" … before). */
  title: string;
  /** The chip's tint and ink (the voucher's face). */
  chipClass: string;
  /** "+10%". */
  bonus: string;
  pay: string;
  get: string;
  /** "bonus in 3 hr" (MESITA-5145: what was paid is ready at once). */
  ready: string;
  /** This guest can buy it now. */
  buyable: boolean;
  /** Not buyable and drawn dimmed (live mode). */
  dimmed: boolean;
  /** Why not, in one short line, when it is not buyable. */
  why: string | null;
};

/** The Offers page's voucher list: TWO PANELS BY HOW MANY YOU CAN BUY
 *  (Pato, 2026-11-16, MESITA-4203: "both are prepayments ... IDK" → "Yes,
 *  rename"): SPECIAL OFFERS (Welcome once per place, VIP one per
 *  visit), then CLASSIC OFFERS, the three sizes, as many as you like (Pato,
 *  2026-11-17, MESITA-4218: "Classic Offers · Special Offers"; Standard Offers
 *  in MESITA-4216; Limited and
 *  Unlimited Vouchers in MESITA-4203).
 *  What the guest paid and the bonus land together 3 hours later (MESITA-4717).
 *  Instant / Prepayment Vouchers in MESITA-4198. One "Prepaid Vouchers" group from MESITA-4173,
 *  Special and Bonus Vouchers in MESITA-4154. The host still opens it by
 *  `?rewards=prepayment` or `?rewards=special`. */
// SPECIAL · CLASSIC NOW LIVE IN HOW IT WORKS (MESITA-5177): the page is one
// list; MESITA-4645 / MESITA-5134's two panels are gone.

/** The vouchers a guest is shown: EVERY ONE, LOCKED OR NOT (Pato,
 *  2026-11-17, MESITA-4220: "DISPLAY VIP EVEN IF BLOCKED"). A voucher not on
 *  sale yet (money-state's VIP today) is a locked row, never
 *  a missing one; it was dropped from the page from MESITA-3831. */
function listedProducts(): Product[] {
  // Welcome, VIP, then Small, Medium, Big (MESITA-4645: the specials lead;
  // no Story since MESITA-4641).
  return [...SPECIAL, ...STANDARD];
}

/** The vouchers in the Offers page's order, Welcome · VIP · Small · Medium ·
 *  Big (MESITA-4645). */
export function voucherOffers(money: PlaceDetail["money"], guest?: PlaceActions["guest"]): VoucherOffer[] {
  const { unavailable, dim, guestLock, buyable, show } = offerRules(money, guest);
  const catalog = money?.catalog ?? {};
  const currency = money?.currency ?? "mxn";
  return listedProducts().filter((p) => show(p.key) !== "hidden").map((p) => {
    const line = catalog[p.key];
    const can = buyable(p.key);
    const status = offerStatus(p.key, can, guestLock(p.key), unavailable[p.key]);
    return {
      key: p.key,
      title: p.name,
      chipClass: FACES[p.key].card,
      bonus: bonusValue(line),
      pay: priceValue(line, currency),
      get: creditValue(line, currency),
      ready: READY_IN,
      buyable: can,
      dimmed: !can && dim,
      why: can ? null : status.text.replace(/\.$/, ""),
    };
  });
}

/** "6:40 pm", or "Tue 6:40 pm" when it is not today (MESITA-4224). */
export function readyClock(iso: string, now = new Date()): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const time = at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase();
  return at.toDateString() === now.toDateString() ? time : `${at.toLocaleDateString("en-US", { weekday: "short" })} ${time}`;
}

/** THE MOST OF ONE VOUCHER IN A BASKET (MESITA-4647): the server's own caps
 *  (`_shared/vouchers.ts` BASKET_MAX_QTY 5; BASKET_ONE_ONLY Welcome, VIP
 *  and, since MESITA-5134, Big: MX$15,000 of credit each against a place's
 *  MX$50,000 limit). The server refuses past them whatever this says. */
export const BASKET_MAX: Record<MoneyVoucherKey, number> = {
  voucher_welcome: 1,
  voucher_vip: 1,
  voucher_200: 5,
  voucher_1000: 5,
  voucher_5000: 1,
};

/** How many of each voucher the guest picked on the Offers page. */
export type Basket = Partial<Record<MoneyVoucherKey, number>>;

/** WHAT PAY CHARGES (MESITA-4647): the picked vouchers in the page's order,
 *  each clamped to its cap, the zero ones and the ones not buyable dropped.
 *  Pure: it decides the basket a card is charged for. */
export function basketItems(
  basket: Basket,
  buyable: (k: MoneyVoucherKey) => boolean = () => true,
  catalog?: Partial<Record<MoneyVoucherKey, VoucherCatalogLine>>,
): VoucherBasketItem[] {
  return listedProducts().flatMap((p) => {
    const raw = basket[p.key] ?? 0;
    const n = Number.isFinite(raw) ? Math.min(Math.max(0, Math.floor(raw)), BASKET_MAX[p.key]) : 0;
    if (n <= 0 || !buyable(p.key)) return [];
    // THE PRICE THE GUEST SAW (MESITA-5134): the buy door refuses a line whose
    // expected_cents is not today's price and credit with `price_changed`.
    const line = catalog?.[p.key];
    return [line ? { voucher: p.key, qty: n, expected_cents: { price_cents: line.price_cents, credit_cents: line.credit_cents } } : { voucher: p.key, qty: n }];
  });
}

/** One line of a basket as the receipt draws it, copied when Pay is tapped. */
type ReceiptLine = { key: MoneyVoucherKey; short: string; qty: number; pay: string };

/** How a basket's charge ended, built from the copy taken at Pay (never the
 *  live steppers or catalog, which may change while the bank answers). */
type Receipt = {
  outcome: "paid" | "processing";
  lines: ReceiptLine[];
  pay: string;
  bonus: string | null;
  get: string;
  /** When the bonus lands (MESITA-5145: the paid part is ready at once). */
  readyAt: string | null;
  /** The receipt's words, in cents, for "ready now" and "+$Y lands at". */
  priceCents: number;
  bonusCents: number;
  currency: string;
  card: { label: string; last4: string } | null;
  at: string;
};

/** The basket's sums from the server's catalog lines, or null when a line
 *  is missing (then nothing can be added up, and Pay waits). */
function basketTotals(items: VoucherBasketItem[], catalog: Partial<Record<MoneyVoucherKey, VoucherCatalogLine>>) {
  let price = 0;
  let bonus = 0;
  let credit = 0;
  let wait = 0;
  for (const i of items) {
    const line = catalog[i.voucher as MoneyVoucherKey];
    if (!line) return null;
    price += line.price_cents * i.qty;
    bonus += line.bonus_cents * i.qty;
    credit += line.credit_cents * i.qty;
    // The bonus's wait (MESITA-5145); the paid part is ready at once.
    wait = Math.max(wait, bonusAfterSec(line));
  }
  return { price, bonus, credit, wait };
}

/** The reads the Offers page pays with: the rules, the catalog and the cards. */
function useOfferCheckout(place: PlaceDetail, actions: PlaceActions | undefined) {
  const money = place.money;
  // The host is still asking list-vouchers and the place read carried no
  // offer: draw the rows, never a guess (MESITA-3388).
  const loading = actions?.vouchersLoading === true && !money;
  const rules = offerRules(money, actions?.guest);
  const catalog = money?.catalog ?? {};
  const currency = money?.currency ?? "mxn";
  const live = Boolean(actions?.onBuyVoucher);
  const buying = actions?.buyingVoucher != null;
  const payCards: PayCards | undefined = actions?.payCards;
  const readyCards = payCards?.state === "ready" ? payCards.cards : null;
  const payCardId = actions?.payCardId ?? null;
  const payCard = readyCards?.find((c) => c.id === payCardId && !isCardExpired(c)) ?? null;
  // Change steps to the next usable card (MESITA-4150).
  const usableCards = readyCards?.filter((c) => !isCardExpired(c)) ?? [];
  const nextCard = () => {
    if (usableCards.length < 2) return;
    const at = usableCards.findIndex((c) => c.id === payCard?.id);
    actions?.onSelectPayCard?.(usableCards[(at + 1) % usableCards.length].id);
  };
  // Signed out: no balance and no cards were read (MESITA-4224, D6).
  const signedOut = live && money != null && money.balance === null && payCards === undefined;
  return {
    loading,
    ...rules,
    catalog,
    currency,
    live,
    buying,
    payCards,
    readyCards,
    payCard,
    canChange: usableCards.length > 1,
    nextCard,
    signedOut,
    needsCard: !signedOut && payCards?.state === "ready" && payCard === null,
  };
}

/** A row of the receipt: a label at the left, the value at the right. */
function ReceiptRow({ label, value, green }: { label: string; value: ReactNode; green?: boolean }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 px-4 text-base">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn("text-right font-semibold tabular-nums", green ? "text-[#00A85A]" : "text-foreground")}>{value}</span>
    </div>
  );
}

/** − n + (MESITA-4647): one voucher's count in the basket, at the right of
 *  its table row (MESITA-5374). Always the three parts: at 0 the minus is
 *  dimmed and the count grey. One "Add" pill at 0 before (MESITA-5360/5361). */
function Stepper({ name, n, max, disabled, onChange }: { name: string; n: number; max: number; disabled: boolean; onChange: (n: number) => void }) {
  const btn =
    // Solid black (Pato, 2026-11-24, MESITA-4923: "make the - and + buttons black").
    // 36px circles in a 44px tap area, so the row keeps room for its numbers.
    "bg-foreground text-paper relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition after:absolute after:-inset-1 hover:opacity-85 disabled:opacity-25";
  return (
    <div className="flex h-11 items-center justify-end gap-0.5" data-offer-stepper>
      <button type="button" aria-label={`Remove one ${name}`} disabled={disabled || n <= 0} onClick={() => onChange(n - 1)} className={btn} data-offer-minus>
        <Minus className="h-3.5 w-3.5" strokeWidth={2.5} />
      </button>
      {/* THE COUNT READS FIRST (Pato, 2026-11-22, MESITA-4672: "make the
          number of amount between - and + more visible"): 18px bold. */}
      <span className={cn("w-7 text-center text-lg leading-none font-bold tabular-nums", n > 0 ? "text-foreground" : "text-muted-foreground")} aria-live="polite" data-offer-qty>
        {n}
      </span>
      <button type="button" aria-label={`Add one ${name}`} disabled={disabled || n >= max} onClick={() => onChange(n + 1)} className={btn} data-offer-plus>
        <Plus className="h-3.5 w-3.5" strokeWidth={2.5} />
      </button>
    </div>
  );
}

/** THE OFFERS PAGE IS A SHOP (Pato, 2026-11-22, MESITA-4647: "the offers can
 *  be multiselected ... don't create a special subpage ... it must feel like
 *  a shopify page. the voucher ticket is not created/saved until the sale is
 *  done"). Each buyable row has − n +; one sticky Pay bar charges the whole
 *  basket once with the saved card; a receipt replaces the list after.
 *  Nothing is stored before the card charge answers: the basket lives in
 *  this component. Each voucher's own ticket page (MESITA-4630) went.
 *  `pick` preselects one voucher (an old link) when it is buyable. */
/** One size for every offer badge (Pato, 2026-11-22, MESITA-4702: "boxes
 *  same size"): cashback and vouchers alike. */
// SMALLER ON A NARROW PHONE (Pato, 2026-11-23, MESITA-4788: "info gets lost,
// make items smaller"): 64px, not 76px, so the name and its line keep room.
// SQUARE (Pato, 2026-11-24, MESITA-4875: "must be squares").
/** HOW IT WORKS BEHIND AN (i) (Pato, 2026-11-23, MESITA-4725: "don't
 *  overexplain there. just the boxes. then below or something an i icon to
 *  see explanation, but don't show that always"): one quiet 44px text button
 *  under a tab's boxes; a tap opens a centred window.
 *  THE ONLY (i) (Pato, 2026-11-23, MESITA-4804: "only one i in how it works.
 *  there display all the info, don't lose info"): the rows' own (i) went;
 *  their deals and rules are in here. */
function HowItWorks({ title, lead, tab, menu, children }: { title: string; lead: string; tab: string; menu?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  const host = typeof document === "undefined" ? null : document.getElementById("mesita-app-card");
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="text-muted-foreground hover:text-foreground flex min-h-11 shrink-0 items-center gap-1.5 self-center px-1 text-sm font-semibold"
        data-how-it-works={tab}
      >
        {/* CENTRED (Pato, 2026-11-23, MESITA-4779: "how it works button maybe be centered"). */}
        <Info className="h-[18px] w-[18px]" strokeWidth={2.25} aria-hidden />
        How it works
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div className={cn(host ? "absolute" : "fixed", "inset-0 z-[135] flex items-center justify-center bg-black/40 p-4")} onClick={() => setOpen(false)} data-how-it-works-dialog={tab}>
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby={`how-${tab}-title`}
                className="bg-card flex max-h-full w-full max-w-md cursor-auto flex-col overflow-hidden rounded-2xl shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="bg-card border-border flex h-14 shrink-0 items-center justify-between border-b pr-1.5 pl-4">
                  <h2 id={`how-${tab}-title`} className="text-foreground text-base font-semibold">
                    {title}
                  </h2>
                  <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="text-foreground hover:bg-muted flex h-11 w-11 items-center justify-center rounded-full transition">
                    <X className="h-6 w-6" strokeWidth={2.25} />
                  </button>
                </div>
                {menu}
                <div key={title} className="scrollbar-thin-dark flex min-h-0 flex-col gap-3 overflow-y-auto p-4">
                  <p className="text-foreground text-base leading-snug" data-how-lead>
                    {lead}
                  </p>
                  {children}
                </div>
              </div>
            </div>,
            host ?? document.body,
          )
        : null}
    </>
  );
}

// ── THE EXPLANATIONS (Pato, 2026-11-24, MESITA-4881: "clearer … with
// illustrations too, beautiful clean design for all the explanations") ──
// One design for Prepay and Cashback: one sentence, three scenes
// (a drawing with real numbers, a bold line, what happens), one closing line.
// No boxes inside boxes. The drawings are the app's own things: the QR, the
// bill, the credit card.

const SCENE_TINT = { prepay: "bg-green-50" } as const;

function Scene({ n, tint, art, title, text }: { n: number; tint: keyof typeof SCENE_TINT; art: ReactNode; title: string; text: string }) {
  return (
    <li className="flex flex-col" data-how-scene={n}>
      <div className={cn("flex h-32 items-center justify-center gap-3 overflow-hidden rounded-2xl px-3", SCENE_TINT[tint])} aria-hidden>
        {art}
      </div>
      <h4 className="text-foreground mt-3 flex items-center gap-2 text-lg leading-tight font-semibold">
        <span className="bg-foreground text-background flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums">{n}</span>
        {title}
      </h4>
      <p className="text-muted-foreground mt-1 text-base leading-snug">{text}</p>
    </li>
  );
}

function Scenes({ children, note }: { children: ReactNode; note: string }) {
  return (
    <>
      <ol className="mt-1 flex flex-col gap-6" data-how-steps>
        {children}
      </ol>
      <p className="text-muted-foreground border-border mt-3 border-t pt-4 text-sm leading-relaxed">{note}</p>
    </>
  );
}

/** IN PERSON ONLY, SAID FIRST (Pato, 2026-11-30, MESITA-5302: "super
 *  important to clarify that … credits is only for visits inside the
 *  restaurant … cannot be used in external delivery apps"): its own box at
 *  the top of every How it works, never a clause in the closing line. */
function InPersonNote() {
  return (
    <div className="bg-muted flex items-start gap-3 rounded-2xl p-4" data-how-in-person>
      <span className="bg-foreground text-background flex h-10 w-10 shrink-0 items-center justify-center rounded-full" aria-hidden>
        <Store className="h-5 w-5" strokeWidth={2.25} />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-foreground text-base leading-tight font-semibold">{IN_PERSON.title}</span>
        <span className="text-foreground text-sm leading-snug">{IN_PERSON.text}</span>
      </span>
    </div>
  );
}

/** HOW CREDITS WORK ON A LOYALTY CARD (Pato, 2026-11-30, MESITA-5302: "in
 *  the card at the bottom add a how it works section or button that opens a
 *  modal"): the Offers page's (i) button and window, with the in-person box
 *  and the rules from lib/credits-help, the one source. */
export function CreditsHowItWorks() {
  return (
    <HowItWorks tab="credits" title="How credits work" lead="Prepay at this place and get a bonus to spend on your visits here.">
      <InPersonNote />
      <ol className="mt-1 flex flex-col gap-4" data-how-steps>
        {CREDIT_RULES.map((r, i) => (
          <li key={r.title} className="flex flex-col" data-how-rule={i + 1}>
            <h4 className="text-foreground flex items-center gap-2 text-base leading-tight font-semibold">
              <span className="bg-foreground text-background flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums">{i + 1}</span>
              {r.title}
            </h4>
            <p className="text-muted-foreground mt-1 pl-8 text-base leading-snug">{r.text}</p>
          </li>
        ))}
      </ol>
    </HowItWorks>
  );
}

/** The guest's credit at the place: the Wallet's black card. */
function ArtCredit({ label, amount }: { label: string; amount: string }) {
  return (
    <span className="bg-foreground text-background flex h-[5.5rem] w-40 min-w-0 flex-col justify-between rounded-2xl px-4 py-3 shadow-sm">
      <span className="flex items-center justify-between text-sm">
        {label}
        <Wallet className="h-4 w-4" strokeWidth={2.25} />
      </span>
      <span className="text-2xl leading-none font-bold tabular-nums">{amount}</span>
    </span>
  );
}

function ArtClock({ text }: { text: string }) {
  return (
    <span className="flex flex-col items-center gap-1">
      <span className="bg-card text-foreground flex h-14 w-14 items-center justify-center rounded-full shadow-sm">
        <Clock className="h-7 w-7" strokeWidth={2} />
      </span>
      <span className="text-foreground text-sm font-semibold">{text}</span>
    </span>
  );
}

/** PREPAY'S HOW IT WORKS, FOUR STEPS, ONE OFFER AT A TIME (Pato, 2026-11-30,
 *  MESITA-5254: "use a top selector menu to see how it works ... Welcome,
 *  Small, Medium, Big ... 1. Pay X 2. Get Y 3. Wait 3 hours 4. Get Z. It's
 *  four steps, not three, it's clearer"): a selector of this place's own
 *  offers on top, the middle one picked, and its numbers in the steps: pay,
 *  get what you paid, wait, get the bonus. Three scenes on the middle offer
 *  alone before (MESITA-4881); spending it is said in the closing line. */
function PrepayHowItWorks({ products, co }: { products: Product[]; co: Checkout }) {
  const { catalog, currency } = co;
  const shown = products.filter((x) => catalog[x.key]);
  const [picked, setPicked] = useState<MoneyVoucherKey | null>(null);
  const p = shown.find((x) => x.key === picked) ?? shown[Math.floor((shown.length - 1) / 2)];
  if (!p) return null;
  const line = catalog[p.key];
  if (!line) return null;
  const pay = whole(priceValue(line, currency));
  const get = whole(creditValue(line, currency));
  const bonus = whole(pesos(line.bonus_cents, currency));
  // "in 3 hours" → "3 hours"; a bonus that lands at once has no wait step.
  const wait = bonusWaitWords(bonusAfterSec(line)).replace(/^in /, "");
  const hasBonus = line.bonus_cents > 0;
  const waits = hasBonus && wait !== "now";
  const scenes: { art: ReactNode; title: string; text: string }[] = [
    {
      art: (
        <>
          <span className="flex h-[5.5rem] w-[5.5rem] flex-col items-center justify-center gap-1 rounded-2xl bg-[#00D66F] text-neutral-950 tabular-nums shadow-sm">
            <span className="text-sm leading-none font-semibold">{p.short}</span>
            <span className="text-2xl leading-none font-bold">{bonusValue(line)}</span>
          </span>
          <span className="text-foreground text-2xl leading-tight font-bold tabular-nums">Pay {pay}</span>
        </>
      ),
      title: `Pay ${pay}`,
      text: "Pick it with the + button and pay with your card.",
    },
    {
      art: <ArtCredit label="Credits" amount={pay} />,
      title: `Get ${pay}`,
      text: "What you paid is in your Wallet right away, as credits to spend here.",
    },
  ];
  if (waits) scenes.push({ art: <ArtClock text={wait} />, title: `Wait ${wait}`, text: "Nothing to do. Your bonus lands by itself." });
  if (hasBonus) {
    scenes.push({
      art: <ArtCredit label="Credits" amount={get} />,
      title: `Get ${bonus} more`,
      text: `Your bonus is added: ${get} in credits from the ${pay} you paid.`,
    });
  }
  return (
    <HowItWorks
      tab="prepay"
      title="How Prepay works"
      lead="Prepay now and get a bonus to spend here on your next visits."
      menu={
        shown.length > 1 ? (
          <div role="tablist" aria-label="Offer" className="border-border flex shrink-0 gap-2 border-b px-4 py-2" data-how-menu>
            {shown.map((x) => (
              <button
                key={x.key}
                type="button"
                role="tab"
                aria-selected={x.key === p.key}
                onClick={() => setPicked(x.key)}
                className={cn(
                  "h-11 min-w-0 flex-1 truncate rounded-xl px-1 text-sm font-semibold transition",
                  x.key === p.key ? "bg-foreground text-background" : "bg-muted text-foreground",
                )}
                data-how-pick={x.key}
              >
                {x.short}
              </button>
            ))}
          </div>
        ) : null
      }
    >
      <InPersonNote />
      <Scenes note="Welcome is only one per place, your first time here. Small, Medium and Big you can buy again, while the place has credit left to sell. To spend your credit, open Pay and show your QR to your waiter: it pays any bill at this place, never the tip, and never expires. You can also send it to a friend as a gift.">
        {scenes.map((sc, i) => (
          <Scene key={sc.title} n={i + 1} tint="prepay" art={sc.art} title={sc.title} text={sc.text} />
        ))}
      </Scenes>
    </HowItWorks>
  );
}

// ONE LIST, NO TABS (Pato, 2026-11-29, MESITA-5169: "remove the division
// between prepay and pay — there are no pay offers — just direct to the
// offers"): the page is the vouchers. Prepay · Pay Bill tabs (MESITA-4710 to
// MESITA-5168) are gone; Pay Bill lives on the Pay tab.

type Checkout = ReturnType<typeof useOfferCheckout> & { notice?: string | null };

/** The lines a refused buy leaves on the Offers page (MESITA-5134). */
export function welcomeFirst(welcome: VoucherCatalogLine | undefined): string {
  const bonus = bonusValue(welcome);
  return bonus === UNREAD ? "Your first one here is Welcome." : `Your first one here is ${bonus}.`;
}
export const PRICE_CHANGED = "Prices here changed. Check the new amounts.";
export const BANK_DECLINED = "Your bank didn't approve the payment.";

/** PREPAY (MESITA-4710): the vouchers, their steppers and the voucher Pay
 *  bar. A section of its own, so a page that stacks the sections again can
 *  reuse it; the basket stays in VouchersPane. */
function PrepaySection({
  products,
  co,
  basket,
  locked,
  count,
  totals,
  failed,
  actions,
  onQty,
  onPay,
}: {
  products: Product[];
  co: Checkout;
  basket: Basket;
  locked: boolean;
  count: number;
  totals: ReturnType<typeof basketTotals>;
  /** No offer was read at all (list-vouchers failed, or none came): the
   *  empty line offers Retry. */
  failed: boolean;
  actions: PlaceActions | undefined;
  onQty: (k: MoneyVoucherKey, n: number) => void;
  onPay: () => void;
}) {
  const { loading, dim, guestLock, buyable, unavailable, catalog, currency, stockOf, maxQty } = co;
  const t = usePlaceProfileT();
  // MESITA-5300: the place sold all its credit; the rows stay, each Sold out.
  const notice = co.notice ?? (co.soldOutAll ? "This place has sold all its credit for now." : null);
  if (!loading && products.length === 0) {
    // EVERY TAB HAS AN EMPTY STATE (MESITA-4710): no row to show, no bar.
    return (
      <p className={cn(CARD, "text-muted-foreground flex shrink-0 flex-col items-center gap-2 px-4 py-6 text-center text-sm")} data-offers-none="prepay">
        No Prepay offers yet.
        {failed && actions?.onLoadVouchers ? (
          <button type="button" onClick={actions.onLoadVouchers} className="text-foreground min-h-9 font-semibold underline underline-offset-2">
            Retry
          </button>
        ) : null}
      </p>
    );
  }
  return (
    <>
      {notice ? (
        <p className={cn(CARD, "text-foreground shrink-0 px-4 py-3 text-sm font-semibold")} role="status" data-offers-notice>
          {notice}
        </p>
      ) : null}
      {/* ONE PLAIN LIST (Pato, 2026-11-29, MESITA-5177: "don't divide into
          sections of special and classical, that can go inside how it works.
          there just make the list of items"): every voucher in one card, in
          the products' order (Welcome, then Small · Medium · Big). The
          Special · Classic panels (MESITA-5134) are gone. */}
      {/* A CARD PER OFFER (Pato, 2026-11-30, MESITA-5254: "better design ...
          don't just divide by lines"): each voucher is its own white card,
          12px apart, on the page's grey ground, as the Buy Credits and Pay
          Bill lists (MESITA-5249). One bordered card of hairlined rows before. */}
      <section className="shrink-0" aria-label="Offers" data-promos="all">
            {/* ONE CARD OF ROWS (Pato, 2026-11-30, MESITA-5340: "this looks
                like shit … propose 10 designs", he picked A): every offer in
                one white card, hairlines between. A row: the bonus in its
                colour with the name under it, "Pay X · Get Y" with the rule
                or stock under it, the stepper. A card per offer with grey
                Now / In 3h tiles before (MESITA-5333). */}
            {/* ITEMS, VERTICAL (Pato, 2026-11-30, MESITA-5356: "more vertical than
                horizontal … instead of a box, use a header … header, then box
                + buy button"): one white card per offer, its colour as the
                header strip, the deal and the stepper under it. One card of
                rows with a colour box at the left before (MESITA-5340/5352). */}
            {/* A TABLE (Pato, 2026-12-01, MESITA-5374: "A · Table" of the five
                designs): one white card. A head line, Offer · Pay · Get, then a
                row per offer: its name, what is paid, what is got in bold, and
                the stepper; under them the bonus as a pill in the offer's
                colour, with the rule or the stock word beside it. Two columns
                of tiles before (MESITA-5360). */}
            <div className={cn(CARD, "overflow-hidden px-3.5")} data-voucher-table>
              <div className={cn(OFFER_ROW, "text-muted-foreground h-9 text-sm")} aria-hidden>
                <span>Offer</span>
                <span className="text-right">Pay</span>
                <span className="text-right">Get</span>
                <span />
              </div>
              <ul data-voucher-catalog>
                {products.map((p) => {
                  const line = catalog[p.key];
                  const pay = priceValue(line, currency);
                  const get = creditValue(line, currency);
                  const can = !loading && buyable(p.key);
                  const bonus = bonusValue(line);
                  const words = line ? prepayRowWords(line, currency) : null;
                  const stock = stockOf(p.key);
                  const soldOut = stock?.state === "sold_out";
                  const blocked = !loading && !can;
                  const why = blocked && !soldOut ? offerStatus(p.key, false, guestLock(p.key), unavailable[p.key]).text : "";
                  // The rule and the stock word (MESITA-5300): Welcome keeps "Only
                  // one per guest"; the others say Few left, and nothing while there
                  // is plenty (Pato, 2026-12-01, MESITA-5362: "Yes, drop it").
                  const stockWord = stock?.state === "few" ? "Few left" : "";
                  const rules = [p.key === "voucher_200" && co.welcomeUsed ? WELCOME_USED : "", p.brief, p.key === "voucher_welcome" ? "" : stockWord].filter(Boolean);
                  const n = basket[p.key] ?? 0;
                  return (
                    <li
                      key={p.key}
                      data-voucher={p.key}
                      data-picked={n > 0 || undefined}
                      className={cn("border-border flex flex-col gap-1 border-t py-3", blocked && dim && "opacity-50")}
                    >
                      <div className={OFFER_ROW}>
                        <span className={cn("truncate text-base font-semibold", blocked && "text-muted-foreground")}>{p.short}</span>
                        {/* The column heads are not spoken, so each amount says
                            its own word to a screen reader. */}
                        <span className="text-right text-sm tabular-nums" data-voucher-pay>
                          <span className="sr-only">Pay </span>
                          {words ? words.pay.replace(/^Pay /, "") : whole(pay)}
                        </span>
                        {/* The whole credit, always (MESITA-5333). */}
                        <span className={cn("text-right text-sm font-bold tabular-nums", blocked && "text-muted-foreground")} data-voucher-deal>
                          <span className="sr-only">Get </span>
                          {words ? words.get.replace(/^Get /, "") : whole(get)}
                        </span>
                        {can && co.live ? (
                          <Stepper name={p.name} n={n} max={maxQty(p.key)} disabled={locked} onChange={(v) => onQty(p.key, v)} />
                        ) : (
                          <span />
                        )}
                      </div>
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={cn("shrink-0 rounded-full px-2 py-0.5 text-sm leading-tight font-extrabold tabular-nums", blocked ? "bg-foreground/10 text-muted-foreground" : OFFERS_PAGE_TONE[p.key])}
                          data-offer-bonus
                        >
                          {bonus}
                        </span>
                        {soldOut ? (
                          <span className="text-muted-foreground text-sm font-semibold" data-voucher-stock="sold_out">
                            Sold out
                          </span>
                        ) : blocked ? (
                          <span className="text-foreground flex min-w-0 items-start gap-1 text-sm font-semibold" data-voucher-why>
                            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={2.5} data-voucher-locked />
                            <span className="min-w-0">{why.replace(/\.$/, "")}</span>
                          </span>
                        ) : rules.length ? (
                          <span className="text-muted-foreground flex min-w-0 flex-wrap gap-x-2 text-sm" data-voucher-limit data-voucher-stock={stock?.state}>
                            {rules.map((r) => (
                              <span key={r} className={cn(r === "Few left" && "text-foreground font-bold")}>
                                {r}
                              </span>
                            ))}
                          </span>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
      </section>
      <PrepayHowItWorks products={products} co={co} />
      {/* THE PAY BAR (MESITA-4647), SHOWN ONCE A VOUCHER IS PICKED (MESITA-4763; always there under (Pato,
          2026-11-22, MESITA-4659; MESITA-4710, d2a): sticky at the bottom,
          the same lines whatever is picked — Pay, Bonus (green), then under a
          hairline the total, You get in 3 hours (MESITA-4717: all of it lands
          together; MESITA-4669, Pato: "a bit confusing, add a line"). Then one purple pill (MESITA-4840). Ready to charge with a saved
          card, it splits in half (MESITA-4669, Pato: "50% of button for the
          payment method, 50% right for the amount … pay x get y, even if a
          bit redundant"): the card on the left (a tap cycles cards, the old
          Change), Pay $X over Get $Y on the right. Every other state is the
          one full-width button: with nothing picked every line reads $0 and
          it says "Select an offer", disabled: an empty basket charges
          nothing. The purple Go to Pay Bill moved to Checkout (MESITA-4710). */}
      {(() => {
        // NO COUNT UNTIL SOMETHING IS PICKED (Pato, 2026-11-23, MESITA-4763),
        // BUT THE BUTTON STAYS, PURPLE SINCE MESITA-4840 (Pato, 2026-11-24, MESITA-4828: "keep the
        // black button at the bottom but say select an offer"): an empty
        // basket draws the button alone, where a voucher can be bought.
        if (count === 0) {
          if (loading || !co.live || !products.some((p) => buyable(p.key))) return null;
          return (
            <div className="bg-card border-border sticky bottom-0 z-10 -mx-4 mt-auto -mb-4 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" data-offer-pay-bar>
              <button type="button" disabled className="flex h-12 w-full items-center justify-center rounded-full bg-[#00D66F] text-base font-semibold text-neutral-950 opacity-60" data-offer-select>
                Select an offer
              </button>
            </div>
          );
        }
        const sum = totals ?? { price: 0, bonus: 0, wait: 0 };
        const amount = (cents: number) => whole(pesos(cents, currency));
        const payDisabled = count === 0 || locked || totals === null || (co.payCards !== undefined && co.payCards.state !== "ready");
        const split = co.payCard !== null && !co.signedOut && count > 0 && totals !== null && !locked;
        return (
          <div className="bg-card border-border sticky bottom-0 z-10 -mx-4 mt-auto -mb-4 flex flex-col gap-2 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" data-offer-pay-bar>
            <dl className="flex flex-col gap-0.5 text-base" data-offer-summary>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-foreground font-semibold">To use now</dt>
                <dd className="text-foreground font-semibold tabular-nums" data-offer-sum-pay>{amount(sum.price)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Bonus {bonusWaitWords(totals ? sum.wait : undefined)}</dt>
                <dd className="font-semibold text-[#00A85A] tabular-nums" data-offer-sum-bonus>+{amount(sum.bonus)}</dd>
              </div>
              <div className="border-border mt-1.5 flex items-center justify-between gap-3 border-t pt-1.5 text-lg">
                <dt className="text-foreground font-bold">You get</dt>
                <dd className="text-foreground font-bold tabular-nums" data-offer-sum-total>{amount(sum.price + sum.bonus)}</dd>
              </div>
            </dl>
            {co.payCards?.state === "error" ? (
              <p className="flex items-center justify-between text-sm" role="alert">
                <span className="text-foreground">Couldn&apos;t load your cards</span>
                <button type="button" onClick={actions?.onRetryPayCards} className="text-foreground min-h-9 shrink-0 font-semibold underline underline-offset-2">
                  Retry
                </button>
              </p>
            ) : null}
            {split && co.payCard && totals ? (
              <div className="flex h-14 w-full items-stretch overflow-hidden rounded-full bg-[#00D66F] text-neutral-950" data-offer-pay-split>
                <button
                  type="button"
                  disabled={!co.canChange}
                  onClick={co.nextCard}
                  className="flex min-w-0 flex-1 items-center justify-center gap-1.5 px-3 text-sm opacity-80 disabled:cursor-default"
                  aria-label={co.canChange ? `Paying with ${co.payCard.label} ending ${co.payCard.last4}. Change card` : `Paying with ${co.payCard.label} ending ${co.payCard.last4}`}
                  data-pay-card-line
                >
                  <CreditCard className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="truncate">
                    {co.payCard.label} •••• {co.payCard.last4}
                  </span>
                  {co.canChange ? <ChevronDown className="h-4 w-4 shrink-0" aria-hidden /> : null}
                </button>
                <span className="my-3 w-px shrink-0 bg-neutral-950/20" aria-hidden />
                <button
                  type="button"
                  disabled={payDisabled}
                  onClick={onPay}
                  className="flex min-w-0 flex-1 flex-col items-center justify-center px-3 leading-tight disabled:opacity-60"
                  data-offer-pay
                >
                  <span className="text-base font-semibold tabular-nums">Pay {amount(totals.price)}</span>
                  <span className="text-xs tabular-nums opacity-70">Get {amount(totals.price + totals.bonus)}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={payDisabled}
                onClick={onPay}
                className="flex h-12 w-full items-center justify-center rounded-full bg-[#00D66F] text-base font-semibold text-neutral-950 hover:bg-[#00c265] disabled:opacity-60"
                data-offer-pay
              >
                {locked ? "Paying…" : co.needsCard ? "Add a card" : totals ? `${t("prepay")} ${amount(totals.price)}` : t("prepay")}
              </button>
            )}
          </div>
        );
      })()}
    </>
  );
}
export function VouchersPane({
  place,
  actions,
  pick,
}: {
  place: PlaceDetail;
  actions?: PlaceActions;
  pick?: string | null;
}) {
  const onLoad = actions?.onLoadVouchers;
  useEffect(() => {
    onLoad?.();
  }, [onLoad]);

  const co = useOfferCheckout(place, actions);
  const { loading, buyable, catalog, currency } = co;
  // The one line a refused buy leaves on the list (welcome_first,
  // price_changed, a bank that said no); the basket stays.
  const [notice, setNotice] = useState<string | null>(null);
  // The guest's own picks; until the first tap, an asked voucher counts as one.
  const [picked, setPicked] = useState<Basket | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [full, setFull] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const paying = useRef(false);
  const [payingNow, setPayingNow] = useState(false);
  const opened = useRef(new Set<MoneyVoucherKey>());
  const asked = !loading && pick && (MONEY_VOUCHER_KEYS as readonly string[]).includes(pick) && buyable(pick as MoneyVoucherKey) ? (pick as MoneyVoucherKey) : null;
  const basket: Basket = picked ?? (asked ? { [asked]: 1 } : {});
  const items = basketItems(basket, (k) => !loading && buyable(k), catalog);
  const count = items.reduce((n, i) => n + i.qty, 0);
  const totals = basketTotals(items, catalog);
  // Locked while a charge is out (MESITA-4647): the basket a card answers for
  // is the basket on screen.
  const locked = co.buying || payingNow;

  const setQty = (k: MoneyVoucherKey, n: number) => {
    if (locked) return;
    // OFFER EVENTS BASELINE (MESITA-4375): offer_sheet_opened is now the
    // first + of each voucher, with whether a saved card is ready.
    if (n > 0 && !opened.current.has(k)) {
      opened.current.add(k);
      actions?.onOfferOpened?.(k, co.payCard !== null);
    }
    setPicked({ ...basket, [k]: Math.min(Math.max(0, n), co.maxQty(k)) });
  };

  const pay = async () => {
    if (!co.live || items.length === 0 || totals === null || locked || paying.current) return;
    // No card yet: Add a card, a modal; the basket stays, the guest taps Pay again.
    if (co.needsCard && actions?.onAddPayCard) {
      actions.onAddPayCard();
      return;
    }
    // THE COPY AT PAY (MESITA-4647): the receipt is built from what was sent.
    const sent = items.map((i) => ({ ...i }));
    const sentTotals = totals;
    const card = co.payCard;
    const lines: ReceiptLine[] = sent.map((i) => {
      const p = listedProducts().find((x) => x.key === i.voucher)!;
      const line = catalog[p.key]!;
      return { key: p.key, short: p.name, qty: i.qty, pay: pesos(line.price_cents * i.qty, currency) };
    });
    paying.current = true;
    setPayingNow(true);
    try {
      setNotice(null);
      const out = await actions?.onBuyVoucher?.(sent, co.signedOut ? null : card?.id ?? null);
      if (out === "full") setFull(true);
      if (out === "welcome_first") setNotice(welcomeFirst(catalog.voucher_welcome));
      if (out === "price_changed") setNotice(PRICE_CHANGED);
      if (out === "bank_declined") setNotice(BANK_DECLINED);
      if (out !== "paid" && out !== "processing") return;
      setReceipt({
        outcome: out,
        lines,
        pay: pesos(sentTotals.price, currency),
        bonus: sentTotals.bonus > 0 ? pesos(sentTotals.bonus, currency) : null,
        get: pesos(sentTotals.credit, currency),
        readyAt: new Date(Date.now() + sentTotals.wait * 1000).toISOString(),
        priceCents: sentTotals.price,
        bonusCents: sentTotals.bonus,
        currency,
        card,
        at: new Date().toISOString(),
      });
      setPicked({});
    } finally {
      paying.current = false;
      setPayingNow(false);
    }
  };

  // The receipt replaces the page body (MESITA-4710); its Done
  // keeps the host's return rules.
  if (receipt) return <BasketReceipt receipt={receipt} onDone={() => (actions?.onOffersDone ? actions.onOffersDone() : setReceipt(null))} />;

  // HIDDEN ROWS ARE GONE (MESITA-4603), never drawn while list-vouchers is
  // still loading (every row is a grey bone then).
  const products = listedProducts().filter((p) => loading || co.show(p.key) !== "hidden");

  return (
    // THE VOUCHERS ON WHITE (MESITA-4727), the bar at the bottom (MESITA-4710).
    <div className="-mx-4 flex flex-1 shrink-0 flex-col pb-4" data-promos-page>
      <div className="flex flex-1 shrink-0 flex-col gap-3 px-4" data-offers-panel>
          <PrepaySection
            products={products}
            co={{ ...co, notice }}
            basket={basket}
            locked={locked}
            count={count}
            totals={totals}
            failed={!place.money}
            actions={actions}
            onQty={setQty}
            // CONFIRM FIRST (Pato, 2026-11-30, MESITA-5354: "before buying,
            // even if saved card, display confirmation modal saying that
            // bonus lands in 3 hours"): with a card, Pay opens the
            // confirmation and only its Pay charges; with none, Pay opens
            // Add a card as before, and the next Pay confirms.
            onPay={() => (co.needsCard ? void pay() : setConfirming(true))}
          />
        {/* ONE LINE UNDER THE LIST (MESITA-5071). */}
        <p className="text-muted-foreground shrink-0 text-center text-sm" data-offers-footer>
          {/* IN PERSON (MESITA-5302). */}
          {CREDITS_FOOTER}
        </p>
      </div>
      {full ? <PlaceFull name={place.name} onClose={() => setFull(false)} /> : null}
      {confirming && totals ? (
        <ConfirmPay
          pay={whole(pesos(totals.price, currency))}
          bonus={whole(pesos(totals.bonus, currency))}
          wait={totals.wait}
          card={co.payCard ? `${co.payCard.label} •••• ${co.payCard.last4}` : null}
          onCancel={() => setConfirming(false)}
          onPay={() => {
            setConfirming(false);
            void pay();
          }}
        />
      ) : null}
    </div>
  );
}

/** CONFIRM YOUR PURCHASE (Pato, 2026-11-30, MESITA-5354, his pick D1): before
 *  any charge, even with a saved card. What you pay now and on which card,
 *  the credit ready now, and the bonus with when it lands. Pay charges;
 *  Cancel keeps the basket. Nothing is charged until this Pay. */
function ConfirmPay({
  pay,
  bonus,
  wait,
  card,
  onPay,
  onCancel,
}: {
  pay: string;
  bonus: string;
  wait: number;
  card: string | null;
  onPay: () => void;
  onCancel: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  const host = document.getElementById("mesita-app-card");
  const at = wait > 0 ? new Date(Date.now() + wait * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "";
  const row = "flex items-baseline justify-between gap-3 py-2.5";
  return createPortal(
    <div className={cn(host ? "absolute" : "fixed", "inset-0 z-[135] flex items-center justify-center bg-black/40 p-6")} onClick={onCancel} data-offer-confirm>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="offer-confirm-title"
        className="bg-card flex w-full max-w-sm cursor-auto flex-col rounded-2xl p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="offer-confirm-title" className="text-foreground text-xl font-bold">
          Confirm your purchase
        </h2>
        <dl className="divide-border mt-3 flex flex-col divide-y text-base tabular-nums">
          <div className={row}>
            <dt className="text-muted-foreground">You pay now{card ? <span className="block text-sm">{card}</span> : null}</dt>
            <dd className="text-foreground font-semibold">{pay}</dd>
          </div>
          <div className={row}>
            <dt className="text-muted-foreground">Credit, ready now</dt>
            <dd className="text-foreground font-semibold">{pay}</dd>
          </div>
          {bonus !== whole("$0") ? (
            <div className={row} data-offer-confirm-bonus>
              <dt className="text-muted-foreground">
                Bonus, {bonusWaitWords(wait).replace(/^in /, "lands in ")}
                {at ? <span className="block text-sm">at {at}</span> : null}
              </dt>
              <dd className="font-semibold text-[#00A85A]">+{bonus}</dd>
            </div>
          ) : null}
        </dl>
        <button
          ref={button}
          type="button"
          onClick={onPay}
          className="mt-5 flex h-12 w-full items-center justify-center rounded-full bg-[#00D66F] text-base font-semibold text-neutral-950 hover:bg-[#00c265]"
          data-offer-confirm-pay
        >
          Pay {pay}
        </button>
        <button type="button" onClick={onCancel} className="bg-muted text-foreground mt-2 flex h-12 w-full items-center justify-center rounded-full text-base font-semibold">
          Cancel
        </button>
      </div>
    </div>,
    host ?? document.body,
  );
}

/** THE PLACE IS FULL (Pato, 2026-11-24, MESITA-4923: "a more prettier
 *  notification when the place is full and has issued enough credit"): a
 *  centred white window, not a red toast. The limit counts this basket, so a
 *  smaller one may still fit; the basket stays. */
function PlaceFull({ name, onClose }: { name: string; onClose: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    button.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const host = document.getElementById("mesita-app-card");
  return createPortal(
    <div className={cn(host ? "absolute" : "fixed", "inset-0 z-[135] flex items-center justify-center bg-black/40 p-6")} onClick={onClose} data-place-full>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="place-full-title"
        aria-describedby="place-full-line"
        className="bg-card flex w-full max-w-sm cursor-auto flex-col items-center gap-2 rounded-2xl p-6 text-center shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="mb-2 flex h-16 w-16 items-center justify-center rounded-full bg-[#00D66F]/15 text-[#00A85A]">
          <Ticket className="h-8 w-8" strokeWidth={2.25} aria-hidden />
        </span>
        <h2 id="place-full-title" className="text-foreground text-xl font-bold">
          Full for now
        </h2>
        <p id="place-full-line" className="text-muted-foreground text-base leading-snug">
          {name} can&apos;t give out this much credit right now. You weren&apos;t charged. Try fewer bonuses, or come back later.
        </p>
        <button
          ref={button}
          type="button"
          onClick={onClose}
          className="bg-foreground text-paper mt-4 flex h-12 w-full items-center justify-center rounded-full text-base font-semibold"
        >
          Got it
        </button>
      </div>
    </div>,
    host ?? document.body,
  );
}

/** THE BASKET'S RECEIPT (MESITA-4647): each line, what was paid, the card,
 *  the credit now, the bonus and when, then Done. */
function BasketReceipt({ receipt, onDone }: { receipt: Receipt; onDone: () => void }) {
  const bonusAt = receipt.readyAt ? readyClock(receipt.readyAt) : "";
  const at = new Date(receipt.at);
  const when = Number.isNaN(at.getTime())
    ? ""
    : at.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const paid = receipt.outcome === "paid";
  return (
    <div className="-mx-4 -mt-4 flex flex-1 shrink-0 flex-col gap-3 px-4 pt-4 pb-4" data-offer-receipt={receipt.outcome}>
      <section className={cn(CARD, "shrink-0 overflow-hidden")}>
        <div className="flex flex-col items-center gap-2 px-4 pt-5 pb-4 text-center">
          <CircleCheck className={cn("h-10 w-10", paid ? "text-[#00A85A]" : "text-muted-foreground")} strokeWidth={2.25} aria-hidden />
          <h3 className={OFFERS_TITLE_CLASS}>{paid ? "Paid" : "Confirming your payment"}</h3>
          <p className="text-muted-foreground text-sm">
            {paid
              ? `${whole(receipt.pay)} ready now.${receipt.bonusCents > 0 ? ` ${bonusLandsWords(receipt.bonusCents, receipt.currency, receipt.readyAt).replace(/MX/g, "")}.` : ""}`
              : "Your bank is confirming it. Your credits show once it does."}
          </p>
        </div>
        <div className="border-border divide-border divide-y border-t">
          {receipt.lines.map((l) => (
            <ReceiptRow key={l.key} label={`${l.qty} × ${l.short}`} value={whole(l.pay)} />
          ))}
          <ReceiptRow label="You paid" value={whole(receipt.pay)} />
          <ReceiptRow label="Card" value={receipt.card ? `${receipt.card.label} •••• ${receipt.card.last4}` : "Card"} />
          {when ? <ReceiptRow label="Date" value={when} /> : null}
          {/* Still confirming (tickets audit #2, MESITA-5313): nothing is
              ready yet, so no Ready now, bonus or You get until it is paid. */}
          {paid ? <ReceiptRow label="Ready now" value={whole(receipt.pay)} /> : null}
          {paid && receipt.bonus ? <ReceiptRow label={bonusAt ? `Bonus lands at ${bonusAt}` : "Bonus in 3 hours"} value={`+${whole(receipt.bonus)}`} green /> : null}
          {paid ? <ReceiptRow label="You get" value={whole(receipt.get)} green /> : null}
        </div>
      </section>
      <button type="button" onClick={onDone} className="bg-foreground text-paper mt-auto flex h-12 w-full shrink-0 items-center justify-center rounded-full text-base font-semibold" data-offer-done>
        Done
      </button>
    </div>
  );
}
