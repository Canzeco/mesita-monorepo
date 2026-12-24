// THE OFFER SLIDES' WORDS (MESITA-4151): plain data, no React, so the row's
// state and its tests read them without a renderer. Nothing moves since
// MESITA-6568: the beat and the moving track are gone.

import type { RewardsSection } from "../rewards-section";
import { PREVIEW_ORDER, type MoneyVoucherKey, type StandardVoucherKey, type VoucherReason } from "../money-state";
import type { SpecialOfferRow, VoucherCatalogLine } from "../place-detail";
import { placeProfileWord, type PlaceProfileCatalogKey } from "../i18n/catalog";
import { moneyLabel, timeOfDay } from "./money";

/** One offer on the moving button (MESITA-3467). */
export type OfferSlide = {
  key: string;
  /** The words before the ink pill. */
  lead: string;
  pill: string;
  /** The pill where room is short (Pato, 2026-11-23, MESITA-4709: "if not
   *  enough space, don't mention the full offer like UP TO X%"): no leading
   *  "Up to", so "10% Back", "30% Bonus". The place screen's Offers tile
   *  and the narrow cards read it; wide pills keep `pill`. */
  pillShort: string;
  /** The place screen's chip: the word with its percent, the kind under it
   *  (Pato, 2026-11-24, MESITA-4853): PAY 5% over CASHBACK. */
  stacked?: { top: string; under: string };
  /** The short word before the pill on Places 3.0's narrow card (MESITA-3671). */
  short: string;
  /** Read aloud in the button's label. */
  spoken: string;
  /** The Offers page section it opens. */
  section: RewardsSection | null;
  /** The box's colour and ink while this slide shows (MESITA-3475). */
  tone: string;
  /** A voucher's bonus in percent; the list band reads the best one. */
  bonus?: number;
  /** The voucher a tap ticks on the Offers page (`?voucher=`, MESITA-4219). */
  voucher?: string;
  /** The place screen's Offers box, the word and the bonus (Pato,
   *  2026-11-28, MESITA-5157: "in prepay be clearer … Prepay (+20% Bonus) …
   *  mention word bonus … but not x amount"): "Prepay +20% Bonus". */
  boxWords?: string;
};

/** What a place offers now: the list row's `offers` and the place screen's
 *  money read both fit. */
export type OfferInput = {
  sell: readonly string[];
  /** MESITA-4764: each voucher's bonus at this place in whole percent, the
   *  server's one rounded number (a list row's field, the owner's pick); a
   *  voucher with none reads 0 and shows no bonus. */
  voucher_pct?: Partial<Record<string, number>> | null;
  /** MESITA-5134: the server's one flag for Prepay (offers on, Stripe
   *  charging, under the credits limit). False: no Prepay offer anywhere.
   *  Absent (an older read): `sell` decides alone. */
  vouchers_on_sale?: boolean | null;
  /** MESITA-5158: Admin › Offers' preview order (the server carries it in
   *  every offers object); absent or malformed reads PREVIEW_ORDER. */
  preview_order?: readonly string[] | null;
  /** MESITA-7659: the bonus a bid starts at, in whole percent, where the
   *  place takes bids (a list row's field). No card draws it since
   *  MESITA-7775 (Bid is a choice inside Buy Credits); the server still sends
   *  it for the builds that do. */
  bid_pct?: number | null;
};

/** A card's bonus button. */
export type CardBonus = { key: "buy"; pct: number };

/** THE CARD'S BONUS BUTTON (Pato, 2026-12-22, MESITA-7659: "a big percent
 *  with a small label", "always the best bonus the place really offers right
 *  now"): Buy Bonus, the highest bonus among the vouchers on sale here. A
 *  place that sells no voucher with a bonus has none: an empty list and no
 *  row. BID HAS NO BUTTON ON A CARD (Pato, 2026-12-23, MESITA-7775: "que solo
 *  diga como Buy Credits ... y salga la tercera que diga como Bid"; the issue:
 *  where the guest sees both, only Buy stays): the blue Bid Bonus button that
 *  sat beside it went, and Bid is the third choice on the page Buy Bonus
 *  opens. Pay Bill is not an offer and never appears here. The number is the
 *  server's (`voucher_pct`), never worked out. */
export function cardBonuses(o: OfferInput | null | undefined): CardBonus[] {
  if (!o) return [];
  const buy = bestVoucherPct(o);
  return buy > 0 ? [{ key: "buy", pct: buy }] : [];
}

/** The highest bonus among the vouchers on sale here, in whole percent; 0
 *  when Prepay is not on sale or none carries a bonus. Medium, off sale
 *  (RETIRED_VOUCHERS), never counts. */
export function bestVoucherPct(o: OfferInput | null | undefined): number {
  if (!o || !prepayOnSale(o)) return 0;
  return o.sell.filter((k) => !RETIRED_VOUCHERS.includes(k)).reduce((best, k) => Math.max(best, voucherPct(o, k)), 0);
}

/** "+20%", the big half of a bonus button. */
export function bonusPctWords(pct: number): string {
  return `+${pct}%`;
}

/** THE PREVIEW'S ONE VOUCHER (MESITA-5134, Pato): the purple Prepay
 *  preview (Home's card, the place's chips, the map card, "Prepay N%")
 *  shows ONE voucher's bonus, the first the place sells in the fixed order
 *  Big → Small (PREVIEW_ORDER, _shared/wallet/money-state.ts; Medium
 *  is off sale and never previewed).
 *  Null when Prepay is not on sale here. */
export function previewVoucherOf(
  o: Pick<OfferInput, "sell" | "vouchers_on_sale" | "preview_order"> | null | undefined,
): StandardVoucherKey | null {
  if (!o || !prepayOnSale(o)) return null;
  return previewOrder(o.preview_order).find((k) => !RETIRED_VOUCHERS.includes(k) && o.sell.includes(k)) ?? null;
}

/** THE PREVIEW ORDER (MESITA-5158): Admin › Offers' order
 *  when the server sent one, else PREVIEW_ORDER. Known keys only, each once,
 *  and any key it lacks appended in the fixed order, so a malformed order
 *  can never hide a voucher on sale. */
export function previewOrder(order: readonly string[] | null | undefined): StandardVoucherKey[] {
  const out: StandardVoucherKey[] = [];
  for (const k of order ?? []) {
    if ((PREVIEW_ORDER as readonly string[]).includes(k) && !out.includes(k as StandardVoucherKey)) out.push(k as StandardVoucherKey);
  }
  for (const k of PREVIEW_ORDER) if (!out.includes(k)) out.push(k);
  return out;
}

/** EVERY ONE, ALWAYS (Pato, 2026-12-02, MESITA-5439: "display always the four
 *  offers, even if not offered by the business or if stock out or whatever,
 *  always display, but displaying doesn't mean enabled"): Small
 *  and Big are drawn on every Offers page, web and phone; one the guest
 *  can't buy is a locked tile with offerLockWord, never a missing one.
 *  Reverses MESITA-4603's "hide what the place doesn't
 *  offer". */
// MEDIUM IS GONE FOR THE MVP (Pato, 2026-12-11, MESITA-6667: "(Small:
// $200MX: 10% Bonus). (Big: $2000MX: 20% Bonus). JUST THAT."): two packs,
// Small · Big.
export const ALWAYS_SHOWN: readonly StandardVoucherKey[] = ["voucher_200", "voucher_5000"];

/** A voucher no guest surface shows or sells (Medium,
 *  MESITA-6667). The key stays in the catalog types for historic purchases
 *  only. */
export const RETIRED_VOUCHERS: readonly string[] = ["voucher_1000"];

/** The money read an offer's lock needs (PlaceMoney's fields). */
export type OfferLockInput = {
  sell: readonly string[];
  unavailable: Partial<Record<string, VoucherReason>>;
  vouchers_on_sale?: boolean | null;
  vouchers_paused?: "off" | "stripe" | "paused" | "no_line" | "limit" | null;
  stock?: Partial<Record<string, { state: "plenty" | "sold_out" }>> | null;
  /** MESITA-7247: with the voucher's credit, whether one more fits the guest. */
  guest_credit?: { held_cents: number; limit_cents: number } | null;
  catalog?: Partial<Record<string, { credit_cents: number }>>;
};

/** ONE LABEL PER GREY VOUCHER (Pato, 2026-12-04, Genesis B2 point 5,
 *  MESITA-5719): "Sold out" when its face value is over the place's
 *  available credit, "Not available" when the owner (or Mesita's override,
 *  admin_vouchers_off, MESITA-5557) switched it off. "Paused for now" is Mesita's buying pause (or Stripe
 *  not charging); "Not at this place yet" is a place that can't sell at all
 *  (no read, no Stripe account, Loyalty Cards off). In the guest's language
 *  (MESITA-5923; English with no locale); "Sold out" stays English. */
export function offerReasonWord(reason: VoucherReason | undefined, locale?: string | null): string {
  if (reason === "off") return placeProfileWord(locale, "lockOff");
  if (reason === "paused") return placeProfileWord(locale, "lockPaused");
  return placeProfileWord(locale, "lockNotHere");
}

/** Why this guest can't buy `key` here now, in one or two words; null when
 *  they can. Sold out first (MESITA-5300), then the guest's own reason, the
 *  owner's switch, the pause, then the place's. No read at all: the place
 *  doesn't sell yet. NO CREDIT LINE IS NOT SOLD OUT (Pato, 2026-12-04,
 *  Genesis B2 point 5, MESITA-5744): a place with no approved credit line
 *  has sold nothing; every voucher reads the place's "Not at this place yet". */
export function offerLockWord(m: OfferLockInput | null | undefined, key: StandardVoucherKey, locale?: string | null): string | null {
  if (!m) return offerReasonWord(undefined, locale);
  if (m.vouchers_on_sale === false && m.vouchers_paused === "no_line") return offerReasonWord(undefined, locale);
  if ((m.vouchers_on_sale === false && m.vouchers_paused === "limit") || m.stock?.[key]?.state === "sold_out") return placeProfileWord(locale, "wordSoldOut");
  if (m.vouchers_on_sale !== false && m.sell.includes(key)) {
    const credit = m.catalog?.[key]?.credit_cents;
    const full = m.guest_credit && credit !== undefined && m.guest_credit.held_cents + credit > m.guest_credit.limit_cents;
    return full ? placeProfileWord(locale, "lockGuestFull") : null;
  }
  const reason = m.unavailable[key];
  if (reason === "off") return offerReasonWord(reason, locale);
  if (m.vouchers_paused === "paused" || m.vouchers_paused === "stripe") return offerReasonWord("paused", locale);
  return offerReasonWord(reason, locale);
}

/** Prepay is on sale here: the server's flag when it sent one, else `sell`. */
export function prepayOnSale(o: Pick<OfferInput, "sell" | "vouchers_on_sale"> | null | undefined): boolean {
  if (!o) return false;
  if (o.vouchers_on_sale === false) return false;
  return o.sell.length > 0;
}

/** "Prepay +N% Bonus" on Home, Search and the map card (MESITA-5134,
 *  MESITA-5158): the preview voucher's bonus (previewVoucherOf), or 0 when
 *  Prepay is not on sale. */
export function prepayPreviewPct(o: OfferInput | null | undefined): number {
  const k = previewVoucherOf(o);
  return k && o ? voucherPct(o, k) : 0;
}

// THE WORDS ARE PATO'S (MESITA-3475, MESITA-3791: "ONLY SHOW THE HIGHEST
// STANDARD VOUCHER"). Pay reads "5% Back" with no "+" (MESITA-3871).
// EVERY OFFER IS GREEN (MESITA-4181, Pato: "I WANT ALL OFFERS GREEN … JUST
// GREENS, LESS CONFUSION"): Link green for all of them.
// THE GREEN IS STRIPE LINK'S (Pato, 2026-11-17, MESITA-4210: "MAKE THE DARK
// GREEN BACK AGAIN. USING THE STRIPE LINK COLORS KINDA"): #00D66F, black ink;
// MESITA-4207's pale green-200 is gone.
// The Story offer is gone (MESITA-4641).
const GREEN = "bg-[#00D66F] text-neutral-950";
/** A Sold-out voucher card (MESITA-6429): the same green at half strength,
 *  the words at full ink so they stay readable. A literal string, so
 *  Tailwind generates it. */
export const GREEN_FADED = "bg-ds-buy-credits-wash text-neutral-950";

/** THE ONE COLOUR MAP (autoplan F5, MESITA-4207): the slides, the Home chips
 *  and the Offers page rows (vouchers.tsx FACES) all read it, so the next
 *  colour call is one edit here. */
// VOUCHERS BLUE, CASHBACK GREEN (Pato, 2026-11-22, MESITA-4701: "all
// cashbacks same color, all prepayments same color. Cashback must be green.
// Vouchers must be blue."): one colour per kind of offer, whatever the size
// Every offer green (MESITA-4181) and one yellow (MESITA-4688) before.
// BLACK INK ON BLUE (Pato, 2026-11-22, MESITA-4702: "use black color in
// prepayments, it gives more confidence. blue background, black letters").
// Blue left with MESITA-4748: Prepay is green again.
// Post's pink went with Stories (MESITA-4766).
// ONE COLOUR PER OFFER, EVERYWHERE (Pato, 2026-11-23, MESITA-4748,
// /plan-design-review D9): Prepay green, Pay purple, the Wallet's
// two tiles' colours, so a colour means the same thing on Home, the place
// screen and Pay. Vouchers blue and cashback green before (MESITA-4701/4702).
// DISCOUNT GREEN, CASHBACK RED-PINK, PREPAY BLUE (Pato, 2026-11-23,
// MESITA-4770: "descuentos en verde, cashback en rosa rojizo y prepagos en
// azul", the type's name always beside the colour). Supersedes MESITA-4748's
// Prepay green / Pay purple. Cashback's red-pink is a coral, apart from
// Post's bubblegum #FF66C4 and Reserve's red. Black ink on all three.
// PREPAY GREEN, CASHBACK BLUE, DISCOUNT RED (Pato, 2026-11-23, MESITA-4777:
// "make prepay green and cashback blue and discount red"): swaps the three
// above the same day. Black ink on all three.
// PREPAY PURPLE, PAY GREEN, ALWAYS (Pato, 2026-11-24, MESITA-4840: "all prepay
// buttons must be purple like stripe (since prepayments are done via stripe)
// and all pay buttons must be green"; discount or cashback, it doesn't matter).
// PREPAY AND PAY BILL BOTH GREEN (Pato, 2026-11-28, MESITA-5145: "green
// buttons and clear labels"): the purple went; the words tell them apart.
/** A Special voucher's card (MESITA-7727): the system's gold with dark
 *  words. Literal strings, so Tailwind generates them. */
const GOLD = "bg-ds-special-credits text-ds-on-special-credits";
/** A Special voucher card this guest cannot buy now: the gold's wash, the
 *  words at full ink. */
export const GOLD_FADED = "bg-ds-special-credits-wash text-ds-on-special-credits";

export const VOUCHER_TONE = {
  // ONE GREEN FOR ALL (Pato, 2026-11-29, MESITA-5234: "all must be same
  // color").
  voucher_200: GREEN,
  voucher_1000: GREEN,
  voucher_5000: GREEN,
  // MESITA-7727: a Special voucher is gold, and only it.
  special_small: GOLD,
  special_big: GOLD,
} satisfies Record<MoneyVoucherKey, string>;
// THE WORDS (Pato, 2026-11-17, MESITA-4219): Classic, the best standard
// voucher, leads; every pill reads "+N% Bonus" on every screen (the "+"
// back, MESITA-4221). Prepay led with "+N%" before.
// PAY, THEN PREPAY (Pato, 2026-11-22, MESITA-4702: "blue for prepayments
// and green for cashbacks · Pay (X% Cashback) · Prepay (Up to X% Bonus)"):
// a green Pay slide where a bill earns cashback, then the blue Prepay slide.
// CASHBACK OFF IN THE MVP (Pato, 2026-11-28, MESITA-5145: "keep cashback out
// of the MVP; focus on prepayments"): no Pay slide on any live surface.
// The one slide: the best standard voucher on sale (offerSlides fills it).
// "Prepay" on the previews since MESITA-4255 (Pato: "instead of classic use
// the word prepay. its just clearer"); the Offers page keeps its "Classic
// Offers" and "Special Offers" panels.
const PREPAY_SLIDE: Pick<OfferSlide, "key" | "section" | "tone"> = { key: "prepay", section: "prepayment", tone: GREEN };

/** A voucher's bonus at this place in whole percent: the server's one
 *  rounded number (`voucher_pct`), 0 when it sent none. Home, Search and the
 *  place screen's row read the same number, so a place never shows 12% in one
 *  and 13% in the other. */
export function voucherPct(offers: Pick<OfferInput, "voucher_pct"> | null | undefined, key: string): number {
  return offers?.voucher_pct?.[key] ?? 0;
}

/** The place's slides, in the fixed order; none = nothing to show. */
export function offerSlides(offers: OfferInput | null | undefined, locale?: string | null): OfferSlide[] {
  if (!offers) return [];
  // ONE VOUCHER (MESITA-5134): the preview's, Big → Small (MESITA-6667).
  const lead = previewVoucherOf(offers);
  const pct = lead ? voucherPct(offers, lead) : 0;
  if (!lead || pct <= 0) return [];
  // ONE BONUS, NOT A RANGE (MESITA-5134; the range of MESITA-5093 went):
  // the preview voucher's.
  const words = placeProfileWord(locale, "wordPctBonus", { pct });
  const prepay = placeProfileWord(locale, "wordPrepay");
  return [{ ...PREPAY_SLIDE, lead: prepay, pill: words, pillShort: words, short: prepay, stacked: { top: `${prepay} +${pct}%`, under: placeProfileWord(locale, "wordBonus") }, spoken: `${prepay}, ${words.toLowerCase()}`, bonus: pct, voucher: lead }];
}

/** What a screen reader hears: every offer, once. */
export function offersLabel(name: string, slides: OfferSlide[], locale?: string | null): string {
  return placeProfileWord(locale, "wordOffersAt", { place: name, offers: slides.map((s) => s.spoken).join("; ") });
}

/** THE PLACE SCREEN ROW'S OFFER WORDS (MESITA-5120, one still slide since
 *  MESITA-6374): laid out like the Reserve box's TODAY / 15:00, the small
 *  caption says what you do (PREPAY UP TO), the big line what you get
 *  (+15% Bonus). A voucher's bonus is its catalog line's (no line, no
 *  slide). Home and Search keep offerSlides. */
export function rowOfferSlides(
  offers:
    | (OfferInput & {
        catalog?: Partial<Record<string, Pick<VoucherCatalogLine, "price_cents" | "bonus_cents">>>;
        currency?: string;
        stock?: Partial<Record<string, { state: string }>> | null;
      })
    | null
    | undefined,
  locale?: string | null,
): OfferSlide[] {
  if (!offers) return [];
  // No cashback slide (MESITA-5145): the Offers box is Prepay only.
  // ONE STILL SLIDE, THE BEST YOU CAN BUY HERE (Pato, 2026-12-08,
  // MESITA-6374: every place has the same three vouchers, so the place
  // screen does not compare offers, it says one number): "PREPAY UP TO"
  // over "+N% Bonus". N is the highest bonus among vouchers on sale here
  // that are not Sold out (a place on a US$1,000 line can never sell Big,
  // so it reads +15%, never +50%); every one Sold out, the best on sale.
  // Ties go to the preview order (Admin › Offers, MESITA-5158). The
  // carousel, one voucher a slide (MESITA-5163), is gone. "Up to" sits in
  // the caption, never the big line (MESITA-4709 keeps it out of pills).
  // PRICES ARE THE SERVER'S: a voucher counts only with its catalog line,
  // never a price worked out from its key name.
  if (!prepayOnSale(offers)) return [];
  const sell = offers.sell.filter((k) => !RETIRED_VOUCHERS.includes(k));
  const vouchers = previewOrder(offers.preview_order)
    .filter((k) => sell.includes(k))
    .flatMap((key) => {
      const line = offers.catalog?.[key];
      if (!line || line.price_cents <= 0) return [];
      // The same ROUNDED whole percent the list row's `voucher_pct` carries
      // (the server rounds it too, MESITA-6146): Home and the place screen
      // never read two different numbers for one voucher.
      return [{ key, pct: Math.round((line.bonus_cents / line.price_cents) * 100), soldOut: offers.stock?.[key]?.state === "sold_out" }];
    })
    .filter((v) => v.pct > 0);
  const best = bestVoucher(vouchers.filter((v) => !v.soldOut)) ?? bestVoucher(vouchers);
  if (!best) return [];
  const lead = placeProfileWord(locale, "wordPrepayUpTo");
  const prepay = placeProfileWord(locale, "wordPrepay");
  const words = placeProfileWord(locale, "wordPctBonus", { pct: best.pct });
  return [{ key: "prepay-up-to", lead, pill: words, pillShort: words, short: prepay, spoken: `${lead} ${words.toLowerCase()}`, section: "prepayment", tone: GREEN, bonus: best.pct, voucher: best.key, boxWords: `${prepay} ${words}` }];
}

/** The highest bonus; the first in the list on a tie. */
function bestVoucher<T extends { pct: number }>(vs: T[]): T | null {
  return vs.reduce<T | null>((b, v) => (b && b.pct >= v.pct ? b : v), null);
}

// ── PAID NOW, BONUS IN 3 HOURS (Pato, 2026-11-28, MESITA-5145) ─────────────
// The paid part of a Prepay is credit at once; its bonus lands 3 hours later
// (the catalog line's bonus_after_sec). Every screen that sells a Prepay says
// both before the guest pays, and every receipt says when the bonus lands.

/** The bonus wait when a catalog line is older than `bonus_after_sec`. */
export const BONUS_WAIT_SEC_DEFAULT = 3 * 60 * 60;

/** The bonus wait every screen says, in whole seconds: `bonus_after_sec`
 *  (3 hours when absent) rounded, never below 0, and 0 for any wait under a
 *  minute. A screen that picks between "lands in …" and "now" asks this,
 *  never the raw value, so a wait under a minute reads "now" and not "lands
 *  now" or "in 0m" (MESITA-5937). */
export function bonusWaitSec(sec: number | null | undefined): number {
  const s = Math.max(0, Math.round(sec ?? BONUS_WAIT_SEC_DEFAULT));
  return s < 60 ? 0 : s;
}

/** "in 3 hours", "in 90 minutes", "now", in the guest's language
 *  (MESITA-5923; English with no locale). */
export function bonusWaitWords(sec: number | null | undefined, locale?: string | null): string {
  const s = bonusWaitSec(sec);
  if (s === 0) return placeProfileWord(locale, "waitNow");
  if (s % 3600 === 0) return s === 3600 ? placeProfileWord(locale, "waitHour") : placeProfileWord(locale, "waitHours", { n: s / 3600 });
  const m = Math.round(s / 60);
  return m === 1 ? placeProfileWord(locale, "waitMinute") : placeProfileWord(locale, "waitMinutes", { n: m });
}

/** "3 hours", "90 minutes", "now": the wait alone, with no "in", for
 *  Prepay's Wait scene (MESITA-5951), in the guest's language. */
export function bonusWaitSpan(sec: number | null | undefined, locale?: string | null): string {
  const s = bonusWaitSec(sec);
  if (s === 0) return placeProfileWord(locale, "waitNow");
  if (s % 3600 === 0) return s === 3600 ? placeProfileWord(locale, "waitSpanHour") : placeProfileWord(locale, "waitSpanHours", { n: s / 3600 });
  const m = Math.round(s / 60);
  return m === 1 ? placeProfileWord(locale, "waitSpanMinute") : placeProfileWord(locale, "waitSpanMinutes", { n: m });
}

/** The catalog line's bonus wait: `bonus_after_sec`, else 3 hours. */
export function bonusAfterSec(line: Pick<VoucherCatalogLine, "bonus_after_sec"> | null | undefined): number {
  return line?.bonus_after_sec ?? BONUS_WAIT_SEC_DEFAULT;
}

/** "MX$1,000 to use now · +MX$150 bonus in 3 hours": every voucher
 *  surface, before purchase. No bonus: just the use-now part. */
export function prepaySplitWords(
  line: Pick<VoucherCatalogLine, "price_cents" | "bonus_cents" | "bonus_after_sec">,
  currency: string,
  locale?: string | null,
): string {
  const now = placeProfileWord(locale, "splitUseNow", { amount: moneyLabel(line.price_cents, currency) });
  if (line.bonus_cents <= 0) return now;
  const bonus = placeProfileWord(locale, "splitBonus", { amount: moneyLabel(line.bonus_cents, currency), wait: bonusWaitWords(bonusAfterSec(line), locale) });
  return `${now} · ${bonus}`;
}

/** A voucher card in words (Pato, 2026-12-08, MESITA-6429, the "H1" card):
 *  "Pay MX$1,000" / "Get MX$1,000 right now" / "Get MX$150 in 3 hours", and
 *  "+15%" for the black Bonus square. Web and phone read the same words, in
 *  the guest's language; "Pay" stays English (MESITA-5951 glossary). Whole
 *  amounts, no cents.
 *
 *  THE CARD NEVER PROMISES MORE THAN THE LEDGER GRANTS: the two Get lines
 *  add up to the line's `credit_cents` (nowCents + laterCents), the server's
 *  number, never a price plus a percent worked out here. `later` is null
 *  when there is no bonus, or when the bonus lands at once: then the now line
 *  carries the whole credit. `pct` is null with no price (callers draw "…").
 *  The "Pay X · Get Y" row of MESITA-5333/5584/6219 went with this card. */
export function prepayRowWords(
  line: Pick<VoucherCatalogLine, "price_cents" | "bonus_cents" | "credit_cents" | "bonus_after_sec">,
  currency: string,
  locale?: string | null,
): {
  /** "Pay MX$1,000". */
  pay: string;
  /** "MX$1,000", the bare price, drawn bold after "Pay ". */
  payAmount: string;
  /** "Get MX$1,000 right now". */
  now: string;
  nowCents: number;
  /** "Get MX$150 in 3 hours", or null. */
  later: string | null;
  laterCents: number | null;
  /** "+15%", or null with no price. */
  pct: string | null;
} {
  const whole = (cents: number) => moneyLabel(cents, currency);
  const wait = bonusWaitSec(bonusAfterSec(line));
  const hasLater = line.bonus_cents > 0 && wait > 0 && line.credit_cents > line.price_cents;
  const nowCents = hasLater ? line.price_cents : line.credit_cents;
  const laterCents = hasLater ? line.credit_cents - line.price_cents : null;
  const payAmount = whole(line.price_cents);
  return {
    pay: placeProfileWord(locale, "payOnly", { pay: payAmount }),
    payAmount,
    now: placeProfileWord(locale, "cardNow", { amount: whole(nowCents) }),
    nowCents,
    later: laterCents === null ? null : placeProfileWord(locale, "cardLater", { amount: whole(laterCents), wait: bonusWaitSpan(bonusAfterSec(line), locale) }),
    laterCents,
    pct: line.price_cents > 0 ? `+${Math.round((line.bonus_cents * 100) / line.price_cents)}%` : null,
  };
}

/** THE SPECIAL ROWS A GUEST SEES (MESITA-7727): the server's rows that are
 *  on sale now, Small then Big. A row that is off, paused or sold out is not
 *  drawn at all: every place without a Mesita Capital purchase answers "sold out", so a
 *  sold-out Special row would sit on every Offers page. No `special` block
 *  (the gate off, an older server, a read that did not ask) is no rows. */
export function specialRows(money: { special?: { offers: readonly SpecialOfferRow[] } } | null | undefined): SpecialOfferRow[] {
  return (money?.special?.offers ?? []).filter((r) => r.on_sale && r.left_count !== 0);
}

/** Whether this guest can buy the row now: on sale, and the one unit fits
 *  the guest's own limit here (the server's `max_qty`, 0 or 1). */
export function specialBuyable(row: Pick<SpecialOfferRow, "on_sale" | "max_qty">): boolean {
  return row.on_sale && row.max_qty >= 1;
}

/** "75 left" under a Special row: the whole vouchers the place can still
 *  sell, the server's count. Null, so no line, when the server could not
 *  count: a number is never made up. */
export function specialLeftWords(leftCount: number | null | undefined, locale?: string | null): string | null {
  if (typeof leftCount !== "number" || !Number.isFinite(leftCount) || leftCount < 1) return null;
  const count = Math.floor(leftCount);
  return placeProfileWord(locale, count === 1 ? "specialLeftOne" : "specialLeft", { count });
}

/** The place's credit as the guest reads it, one line above the catalog
 *  (Pato, 2026-12-04, Genesis B4, MESITA-5599: "show the place's available
 *  credit to the guest"): "MX$4,000 of MX$6,000 credits available", the
 *  amounts the offer read carries (place_credit, MESITA-5583), which are the
 *  Business Credit page's. Null, so no line, when the read carries no
 *  amounts (older server, failed capacity read) or the place has no limit at
 *  all (0 of 0 says nothing a guest can use). Web and phone read the same
 *  words, in the guest's language (MESITA-5923). */
export function placeCreditWords(
  credit: { available_cents: number; limit_cents: number } | null | undefined,
  currency: string,
  locale?: string | null,
  /** The place's name (MESITA-6219, D5): "Taquería Orinoco has MX$14,664
   *  left to sell", so the line can't be read as the guest's own credit.
   *  Without it, "MX$14,664 left to sell here". */
  place?: string | null,
): string | null {
  if (!credit || !Number.isFinite(credit.available_cents) || !Number.isFinite(credit.limit_cents) || credit.limit_cents <= 0) return null;
  const available = Math.min(Math.max(credit.available_cents, 0), credit.limit_cents);
  const amount = moneyLabel(available, currency);
  return place?.trim() ? placeProfileWord(locale, "placeCreditAt", { place: place.trim(), available: amount }) : placeProfileWord(locale, "placeCredit", { available: amount });
}

/** "18:40" in the place's timezone (the device's when unknown): the one
 *  clock, timeOfDay (MESITA-6154). */
export function placeClock(iso: string, timeZone?: string | null): string {
  return timeOfDay(iso, timeZone);
}

/** The receipt's bonus words: "+MX$150 lands at 18:40", or "+MX$150
 *  landed" once its time has passed. `more` adds "· more pending" when other
 *  bonuses wait too. In `opts.locale`'s language (MESITA-5923; English
 *  with none). */
export function bonusLandsWords(
  bonusCents: number,
  currency: string,
  landsAt: string | null | undefined,
  opts: { timeZone?: string | null; now?: Date; more?: boolean; locale?: string | null } = {},
): string {
  const amount = `+${moneyLabel(bonusCents, currency)}`;
  const now = opts.now ?? new Date();
  const base = !landsAt || new Date(landsAt).getTime() <= now.getTime()
    ? placeProfileWord(opts.locale, "bonusLanded", { amount })
    : placeProfileWord(opts.locale, "bonusLandsAt", { amount, time: placeClock(landsAt, opts.timeZone) });
  return opts.more ? `${base} · ${placeProfileWord(opts.locale, "bonusMorePending")}` : base;
}

/** One part of a voucher ticket: its amount and the few words that say
 *  whether it can be spent yet. */
export type VoucherPart = {
  key: "paid" | "bonus";
  label: string;
  /** "MX$1,000", and the bonus with its sign: "+MX$150". */
  amount: string;
  /** "Available now" · "Processing" · "Available at 18:40" · "Available",
   *  in the guest's language ("Processing", a ticket status, stays English). */
  words: string;
  /** Spendable now. */
  available: boolean;
  /** When a part still on hold is released, while that is still ahead. */
  releaseAt: string | null;
};

/** A VOUCHER TICKET'S TWO PARTS (Pato, 2026-12-04, MESITA-5602): what was
 *  paid is credit at once, the bonus 3 hours later, and the ticket says so
 *  for each: "MX$1,000 · Available now", "+MX$150 · Available at 18:40", then
 *  "Available" once it is released. Whether a part is on hold is the wallet
 *  line's own `pending`, the server's word, never this device's clock: a bonus
 *  whose time has passed but is still held reads "Available soon". The total
 *  is the two amounts added. Null when the purchase came with no bonus.
 *  The words read in `opts.locale`'s language (MESITA-5923); the labels
 *  Paid and Bonus stay English, as the receipt's rows do. */
export function voucherParts(
  v: {
    paidCents: number;
    /** The card is still going through. */
    paidPending: boolean;
    bonusCents: number;
    bonusPending: boolean;
    bonusAt?: string | null;
    currency: string;
  },
  opts: { timeZone?: string | null; now?: Date; locale?: string | null } = {},
): { parts: [VoucherPart, VoucherPart]; total: string } | null {
  const w = (k: PlaceProfileCatalogKey, values?: Record<string, string>) => placeProfileWord(opts.locale, k, values);
  if (!(v.bonusCents > 0)) return null;
  const now = (opts.now ?? new Date()).getTime();
  const at = v.bonusAt ? new Date(v.bonusAt).getTime() : NaN;
  const ahead = v.bonusPending && Number.isFinite(at) && at > now;
  return {
    parts: [
      {
        key: "paid",
        label: w("wordPaid"),
        amount: moneyLabel(v.paidCents, v.currency),
        words: v.paidPending ? w("wordProcessing") : w("partAvailableNow"),
        available: !v.paidPending,
        releaseAt: null,
      },
      {
        key: "bonus",
        label: w("wordBonus"),
        amount: `+${moneyLabel(v.bonusCents, v.currency)}`,
        words: !v.bonusPending
          ? w("partAvailable")
          : ahead
            ? w("partAvailableAt", { time: placeClock(v.bonusAt as string, opts.timeZone) })
            : w("partAvailableSoon"),
        available: !v.bonusPending,
        releaseAt: ahead ? (v.bonusAt as string) : null,
      },
    ],
    total: moneyLabel(v.paidCents + v.bonusCents, v.currency),
  };
}
