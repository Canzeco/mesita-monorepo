// THE OFFER SLIDES' WORDS (MESITA-4151): plain data, no React, so the row's
// state and its tests read them without a renderer. The beat and the moving
// track are components/place-detail/offer-slides.tsx.

import type { RewardsSection } from "../rewards-section";
import { PREVIEW_ORDER, type MoneyVoucherKey, type VoucherReason } from "../money-state";
import { WELCOME_REQUIREMENTS, type VoucherCatalogLine, type WelcomeRequirement } from "../place-detail";
import { placeProfileWord, type PlaceProfileCatalogKey } from "../i18n/catalog";
import { DEFAULT_CURRENCY, moneyLabel } from "./money";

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
  /** MESITA-4702: the place's highest cashback line in percent; absent or
   *  null = no cashback earned there (Loyalty Cards Off, every line Off). */
  cashback_pct?: number | null;
  /** Every cashback line is the same rate: the slide drops "Up to". */
  cashback_flat?: boolean;
  /** A list row's lines in whole percent (null = that line gives nothing),
   *  for the range (MESITA-5093). */
  welcome_pct?: number | null;
  returning_pct?: number | null;
  /** The place screen's money read carries the lines themselves (PlaceMoney). */
  cashback?: {
    welcome_bps: number;
    returning_bps: number;
    /** The line this guest's next bill falls in (null signed out). */
    line?: "welcome" | "returning" | null;
  } | null;
  /** MESITA-4764: each voucher's bonus at this place in whole percent (a
   *  list row's field, the owner's pick); absent reads STANDARD_BONUS. */
  voucher_pct?: Partial<Record<string, number>> | null;
  /** MESITA-5134: the server's one flag for Prepay (offers on, Stripe
   *  charging, under the credits limit). False: no Prepay offer anywhere.
   *  Absent (an older read): `sell` decides alone. */
  vouchers_on_sale?: boolean | null;
  /** MESITA-5158: Admin › Offers' preview order (the server carries it in
   *  every offers object); absent or malformed reads PREVIEW_ORDER. */
  preview_order?: readonly string[] | null;
};

/** THE PREVIEW'S ONE VOUCHER (MESITA-5134, Pato): the purple Prepay
 *  preview (Home's card, the place's chips, the map card, "Prepay N%")
 *  shows ONE voucher's bonus, the first the place sells in the fixed order
 *  Welcome → Medium → Small → Big (PREVIEW_ORDER, _shared/wallet/money-state.ts).
 *  Null when Prepay is not on sale here. */
export function previewVoucherOf(
  o: Pick<OfferInput, "sell" | "vouchers_on_sale" | "preview_order"> | null | undefined,
): MoneyVoucherKey | null {
  if (!o || !prepayOnSale(o)) return null;
  return previewOrder(o.preview_order).find((k) => o.sell.includes(k)) ?? null;
}

/** THE PREVIEW ORDER (Pato, 2026-11-28, MESITA-5158: "first the welcome if
 *  available, then medium … then small … then big … add that configuration
 *  to decide which item must be shown at the top"): Admin › Offers' order
 *  when the server sent one, else PREVIEW_ORDER. Known keys only, each once,
 *  and any key it lacks appended in the fixed order, so a malformed order
 *  can never hide a voucher on sale. */
export function previewOrder(order: readonly string[] | null | undefined): MoneyVoucherKey[] {
  const out: MoneyVoucherKey[] = [];
  for (const k of order ?? []) {
    if ((PREVIEW_ORDER as readonly string[]).includes(k) && !out.includes(k as MoneyVoucherKey)) out.push(k as MoneyVoucherKey);
  }
  for (const k of PREVIEW_ORDER) if (!out.includes(k)) out.push(k);
  return out;
}

/** THE FOUR, ALWAYS (Pato, 2026-12-02, MESITA-5439: "display always the four
 *  offers, even if not offered by the business or if stock out or whatever,
 *  always display, but displaying doesn't mean enabled"): Welcome, Small,
 *  Medium, Big are drawn on every Offers page, web and phone; one the guest
 *  can't buy is a locked tile with offerLockWord, never a missing one.
 *  Reverses MESITA-4603's "hide what the place doesn't
 *  offer". */
export const ALWAYS_SHOWN: readonly MoneyVoucherKey[] = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"];

/** The money read an offer's lock needs (PlaceMoney's fields). */
export type OfferLockInput = {
  sell: readonly string[];
  unavailable: Partial<Record<string, VoucherReason>>;
  vouchers_on_sale?: boolean | null;
  vouchers_paused?: "off" | "stripe" | "paused" | "no_line" | "limit" | null;
  stock?: Partial<Record<string, { state: "plenty" | "sold_out" }>> | null;
  /** MESITA-5746: Welcome's requirements this guest lacks (the server's). */
  welcome_missing?: readonly string[] | null;
};

/** ONE LABEL PER GREY VOUCHER (Pato, 2026-12-04, Genesis B2 point 5,
 *  MESITA-5719): "Sold out" when its face value is over the place's
 *  available credit, "Not available" when the owner (or Mesita's override,
 *  admin_vouchers_off, MESITA-5557) switched it off, "You had yours here"
 *  for a used Welcome. "Paused for now" is Mesita's buying pause (or Stripe
 *  not charging); "Not at this place yet" is a place that can't sell at all
 *  (no read, no Stripe account, Loyalty Cards off). In the guest's language
 *  (MESITA-5923; English with no locale); "Sold out" stays English. */
export function offerReasonWord(reason: VoucherReason | undefined, locale?: string | null): string {
  if (reason === "used") return placeProfileWord(locale, "lockUsed");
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
export function offerLockWord(m: OfferLockInput | null | undefined, key: MoneyVoucherKey, locale?: string | null): string | null {
  if (!m) return offerReasonWord(undefined, locale);
  if (m.vouchers_on_sale === false && m.vouchers_paused === "no_line") return offerReasonWord(undefined, locale);
  if ((m.vouchers_on_sale === false && m.vouchers_paused === "limit") || m.stock?.[key]?.state === "sold_out") return "Sold out";
  if (m.vouchers_on_sale !== false && m.sell.includes(key)) return null;
  const reason = m.unavailable[key];
  if (reason === "used" || reason === "off") return offerReasonWord(reason, locale);
  if (m.vouchers_paused === "paused" || m.vouchers_paused === "stripe") return offerReasonWord("paused", locale);
  // MESITA-5785: Welcome names what the guest still lacks.
  const missing = offerWelcomeMissing(m, key);
  if (missing) return welcomeMissingWords(missing, locale ?? "en");
  return offerReasonWord(reason, locale);
}

/** WELCOME SAYS WHAT IS MISSING (Pato, 2026-12-04, Genesis C3 and B2 point 8,
 *  MESITA-5785: "when requirements are missing, the Welcome card … is gray
 *  and names what is missing, with a link straight to the Welcome list"):
 *  the requirements the server lists for this guest, in the fixed order,
 *  when Welcome is locked for that reason alone; null otherwise (on sale,
 *  sold out, paused, no credit line, already had, signed out). The server
 *  decides; this only reads its answer. */
export function offerWelcomeMissing(m: OfferLockInput | null | undefined, key: MoneyVoucherKey): WelcomeRequirement[] | null {
  if (!m || key !== "voucher_welcome") return null;
  if (m.vouchers_on_sale === false || m.stock?.[key]?.state === "sold_out" || m.sell.includes(key)) return null;
  if (m.unavailable[key] !== "requirements_missing") return null;
  if (m.vouchers_paused === "paused" || m.vouchers_paused === "stripe") return null;
  const listed = m.welcome_missing ?? [];
  const missing = WELCOME_REQUIREMENTS.filter((r) => listed.includes(r));
  return missing.length > 0 ? missing : null;
}

const NEEDS_WORD: Record<WelcomeRequirement, PlaceProfileCatalogKey> = {
  phone: "welcomeNeedsPhone",
  instagram: "welcomeNeedsInstagram",
  photo: "welcomeNeedsPhoto",
};

/** "Verify your phone and add a photo to unlock", in the guest's language
 *  (en, es-MX, pt-BR; anything else reads English): one phrase per missing
 *  requirement, the last two joined by "and", commas before. Null with
 *  nothing to name. */
export function welcomeMissingWords(missing: readonly WelcomeRequirement[] | null | undefined, locale: string | null | undefined): string | null {
  const items = WELCOME_REQUIREMENTS.filter((r) => missing?.includes(r));
  if (items.length === 0) return null;
  const word = (k: PlaceProfileCatalogKey) => placeProfileWord(locale, k);
  const phrases = items.map((r) => word(NEEDS_WORD[r]));
  const list = phrases.length === 1 ? phrases[0] : `${phrases.slice(0, -1).join(", ")} ${word("listAnd")} ${phrases[phrases.length - 1]}`;
  const sentence = word("welcomeUnlock").replace("{items}", list);
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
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
// The Story offer is gone (MESITA-4641). The Welcome offer is back
// (MESITA-4645; gone 2026-11-21, MESITA-4636), green like every offer.
const GREEN = "bg-[#00D66F] text-neutral-950";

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
export const VOUCHER_TONE: Record<MoneyVoucherKey, string> = {
  // ONE GREEN FOR THE FOUR (Pato, 2026-11-29, MESITA-5234: "all must be same
  // color, don't make welcome blue"): Welcome was sky under MESITA-5177.
  voucher_welcome: GREEN,
  voucher_200: GREEN,
  voucher_1000: GREEN,
  voucher_5000: GREEN,
};
/** THE OFFERS PAGE'S BOXES (Pato, 2026-11-30, MESITA-5291: "make welcome …
 *  green but like green turquesa, a bit different color, but keep the greens
 *  for classic vouchers and the pay button … even in the welcome offer
 *  preview in the home and map and profile page, keep the green, that colour
 *  is only for that offers page"): Welcome turquoise on the Offers page rows
 *  only; every other surface reads VOUCHER_TONE. */
export const OFFERS_PAGE_TONE: Record<MoneyVoucherKey, string> = {
  ...VOUCHER_TONE,
  voucher_welcome: "bg-[#2DD4BF] text-neutral-950",
};
/** Pay Bill's green, the same as Prepay's (MESITA-5145). Cashback is off in
 *  the MVP; old receipts still read this for their cashback line. */
export const CASHBACK_TONE = GREEN;
// THE WORDS (Pato, 2026-11-17, MESITA-4219): Classic, the best standard
// voucher, leads; every pill reads "+N% Bonus" on every screen (the "+"
// back, MESITA-4221). Prepay led with "+N%" before.
// PAY, THEN PREPAY (Pato, 2026-11-22, MESITA-4702: "blue for prepayments
// and green for cashbacks · Pay (X% Cashback) · Prepay (Up to X% Bonus)"):
// a green Pay slide where a bill earns cashback, then the blue Prepay slide.
// CASHBACK OFF IN THE MVP (Pato, 2026-11-28, MESITA-5145: "keep cashback out
// of the MVP; focus on prepayments"): no Pay slide on any live surface.
const OFFER_SLIDES: OfferSlide[] = [
  // The best standard voucher on sale (offerSlides picks it).
  // "Prepay" on the previews since MESITA-4255 (Pato: "instead of classic use
  // the word prepay. its just clearer"); the Offers page keeps its "Classic
  // Offers" and "Special Offers" panels.
  { key: "prepay", lead: "Prepay", pill: "", pillShort: "", short: "Prepay", spoken: "Prepay", section: "prepayment", tone: GREEN },
  // No Welcome voucher slide since MESITA-4698: Welcome is a cashback line.
];

/** The vouchers' default bonuses: ONE PACKAGE FOR EVERY PLACE (MESITA-5134,
 *  the `cashback_defaults` seed and the server's fallback catalog): Small
 *  +10%, Medium +15%, Big +50%, Welcome +50%. Mesita changes them in Admin
 *  for every place at once; a row's `voucher_pct` carries the live ones. */
export const STANDARD_BONUS: Record<string, number> = {
  voucher_200: 10,
  voucher_1000: 15,
  voucher_5000: 50,
  // Welcome, a guest's first Small at each place. Last, so a size wins a
  // tie for the lead voucher.
  voucher_welcome: 50,
};

/** A voucher's bonus at this place in whole percent: the row's number, else
 *  the package default. */
export function voucherPct(offers: Pick<OfferInput, "voucher_pct"> | null | undefined, key: string): number {
  return offers?.voucher_pct?.[key] ?? STANDARD_BONUS[key] ?? 0;
}

/** The place's slides, in the fixed order; none = nothing to show. */
export function offerSlides(offers: OfferInput | null | undefined): OfferSlide[] {
  if (!offers) return [];
  const sell = new Set(prepayOnSale(offers) ? offers.sell : []);
  // ONE VOUCHER (MESITA-5134): the preview's, Welcome → Medium → Small → Big.
  const lead = previewVoucherOf(offers);
  const top: [string, number] | null = lead ? [lead, voucherPct(offers, lead)] : null;
  return OFFER_SLIDES.flatMap((s): OfferSlide[] => {
    if (s.key === "prepay") {
      if (!top || top[1] <= 0) return [];
      // ONE BONUS, NOT A RANGE (MESITA-5134; the range of MESITA-5093 went):
      // the preview voucher's.
      const words = `+${top[1]}% Bonus`;
      return [{ ...s, pill: words, pillShort: words, stacked: { top: `Prepay +${top[1]}%`, under: "Bonus" }, spoken: `Prepay, ${words.toLowerCase()}`, bonus: top[1], voucher: top[0] }];
    }
    return sell.has(s.key) ? [s] : [];
  });
}

/** What a screen reader hears: every offer, once. */
export function offersLabel(name: string, slides: OfferSlide[]): string {
  return `Offers at ${name}: ${slides.map((s) => s.spoken).join("; ")}`;
}

/** "MX$200", "MX$1,000": a price in the one money format (MESITA-5559). */
function priceWords(cents: number, currency: string | undefined): string {
  return moneyLabel(cents, currency ?? DEFAULT_CURRENCY);
}

/** THE PLACE SCREEN ROW'S OFFER WORDS: ONE OFFER A SLIDE (Pato, 2026-11-28,
 *  MESITA-5120: "Prepay MX$200 / 5% cashback … or pay y / 20% bonus. top
 *  (for pay or prepay x), bottom for (amount and type)"). Laid out like the
 *  Reserve box's TODAY / 15:00: the small caption says what you do (PAY,
 *  PREPAY MX$200), the big line what you get (5% Cashback, +10% Bonus).
 *  "Pay", not "Pay Bill" (Pato, 2026-11-28, MESITA-5134: "don't say pay
 *  bill here in offers, just say pay, its cleaner"; undoes MESITA-5128).
 *  Every voucher on sale, the preview's first (MESITA-5163). Cashback reads the
 *  rate of this guest's next bill when the server names its line, else the
 *  range of the lines that are on. A voucher's bonus and price are its catalog
 *  line's (no line, no slide). Home and Search keep offerSlides. */
export function rowOfferSlides(
  offers: (OfferInput & { catalog?: Partial<Record<string, Pick<VoucherCatalogLine, "price_cents" | "bonus_cents">>>; currency?: string }) | null | undefined,
): OfferSlide[] {
  if (!offers) return [];
  const out: OfferSlide[] = [];
  // No cashback slide (MESITA-5145): the Offers box shows Prepay slides only.
  // EVERY VOUCHER, TURNING (Pato, 2026-11-29, MESITA-5163: "offers carousel
  // should also be dancing … x / y / z"): each voucher on sale, a slide each,
  // in the preview order (Admin › Offers, MESITA-5158; Welcome in Small's
  // place), so the preview's leads. One voucher (MESITA-5134) before.
  // PRICES ARE THE SERVER'S: a voucher shows only with its catalog line,
  // never a price worked out from its key name (voucher_200 sells MX$100,
  // voucher_5000 MX$10,000).
  if (!prepayOnSale(offers)) return out;
  const sell = offers.sell.includes("voucher_welcome") ? offers.sell.filter((k) => k !== "voucher_200") : offers.sell;
  const vouchers = previewOrder(offers.preview_order)
    .filter((k) => sell.includes(k))
    .flatMap((key) => {
      const line = offers.catalog?.[key];
      if (!line || line.price_cents <= 0) return [];
      return [{ key, price: line.price_cents, pct: Math.round((line.bonus_cents / line.price_cents) * 100) }];
    })
    .filter((v) => v.pct > 0);
  for (const v of vouchers) {
    const lead = `Prepay ${priceWords(v.price, offers.currency)}`;
    const words = `+${v.pct}% Bonus`;
    out.push({ key: `prepay-${v.key}`, lead, pill: words, pillShort: words, short: "Prepay", spoken: `${lead}, ${words.toLowerCase()}`, section: "prepayment", tone: GREEN, bonus: v.pct, voucher: v.key, boxWords: `Prepay ${words}` });
  }
  return out;
}

// ── PAID NOW, BONUS IN 3 HOURS (Pato, 2026-11-28, MESITA-5145) ─────────────
// The paid part of a Prepay is credit at once; its bonus lands 3 hours later
// (the catalog line's bonus_after_sec). Every screen that sells a Prepay says
// both before the guest pays, and every receipt says when the bonus lands.

/** The bonus wait when a catalog line is older than `bonus_after_sec`. */
export const BONUS_WAIT_SEC_DEFAULT = 3 * 60 * 60;

/** The bonus wait every screen says, in whole seconds: `bonus_after_sec`
 *  (3 hours when absent) rounded, never below 0. A screen that picks
 *  between "lands in …" and "now" asks this, never the raw value, so a wait
 *  under half a second reads "now" and not "lands now" (MESITA-5937). */
export function bonusWaitSec(sec: number | null | undefined): number {
  return Math.max(0, Math.round(sec ?? BONUS_WAIT_SEC_DEFAULT));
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

/** "in 3h", "in 30m", "now": the Offers row's short bonus wait. */
export function bonusWaitShort(sec: number | null | undefined): string {
  const s = bonusWaitSec(sec);
  if (s === 0) return "now";
  if (s % 3600 === 0) return `in ${s / 3600}h`;
  return `in ${Math.round(s / 60)}m`;
}

/** "in 3 h", "in 30 min", "now": the catalog row's bonus wait (MESITA-5584),
 *  in the guest's language (MESITA-5923; English with no locale). */
export function bonusWaitRow(sec: number | null | undefined, locale?: string | null): string {
  const s = bonusWaitSec(sec);
  if (s === 0) return placeProfileWord(locale, "waitNow");
  if (s % 3600 === 0) return placeProfileWord(locale, "waitRowHours", { n: s / 3600 });
  return placeProfileWord(locale, "waitRowMinutes", { n: Math.round(s / 60) });
}

/** A Prepay row in words. MESITA-5206 made the row explain itself; Pato,
 *  2026-11-30, MESITA-5291: "Pay X, Get Y+Z (title) · Get Y like rn · Get Z
 *  in 3h". The title is ALWAYS "Pay X · Get Y", Y the whole credit (Pato,
 *  2026-11-30, MESITA-5333: "must ALWAYS BE pay X, get Y. not Get X + Z, is
 *  clearer"); the two lines under it split Y and say when each part arrives. Whole amounts, no cents, no
 *  MX. `later` is null with no bonus. Web and phone read the same words.
 *  `split` reads in the guest's language (MESITA-5923); the Pay and Get
 *  words stay English. */
export function prepayRowWords(
  line: Pick<VoucherCatalogLine, "price_cents" | "bonus_cents" | "credit_cents" | "bonus_after_sec">,
  currency: string,
  locale?: string | null,
): {
  pay: string;
  get: string;
  now: string;
  later: string | null;
  /** The row's two tiles (MESITA-5333): "MX$100" now; "+MX$50" and "In 3h" later. */
  tiles: { now: string; later: string | null; when: string | null };
  /** The catalog row and the pay button, one line (Pato, 2026-12-04,
   *  MESITA-5584): "Pay MX$1,000 · Get MX$1,150". */
  title: string;
  /** Under it, what lands when: "MX$1,000 now · +MX$150 in 3 h"; with no
   *  bonus, "MX$1,000 now". */
  split: string;
} {
  const whole = (cents: number) => moneyLabel(cents, currency);
  const bonus = line.bonus_cents > 0;
  const wait = bonusWaitShort(bonusAfterSec(line));
  const pay = `Pay ${whole(line.price_cents)}`;
  const get = `Get ${whole(line.price_cents + Math.max(0, line.bonus_cents))}`;
  const nowPart = placeProfileWord(locale, "splitNow", { amount: whole(line.price_cents) });
  return {
    title: `${pay} · ${get}`,
    split: bonus ? `${nowPart} · +${whole(line.bonus_cents)} ${bonusWaitRow(bonusAfterSec(line), locale)}` : nowPart,
    tiles: {
      now: whole(line.price_cents),
      later: bonus ? `+${whole(line.bonus_cents)}` : null,
      when: bonus ? wait.charAt(0).toUpperCase() + wait.slice(1) : null,
    },
    pay,
    get,
    now: `Get ${whole(line.price_cents)} now`,
    later: bonus ? `Get ${whole(line.bonus_cents)} ${bonusWaitShort(bonusAfterSec(line))}` : null,
  };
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
): string | null {
  if (!credit || !Number.isFinite(credit.available_cents) || !Number.isFinite(credit.limit_cents) || credit.limit_cents <= 0) return null;
  const available = Math.min(Math.max(credit.available_cents, 0), credit.limit_cents);
  return placeProfileWord(locale, "placeCredit", { available: moneyLabel(available, currency), limit: moneyLabel(credit.limit_cents, currency) });
}

/** "18:40" in the place's timezone (the device's when unknown). */
export function placeClock(iso: string, timeZone?: string | null): string {
  const d = new Date(iso);
  try {
    return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, ...(timeZone ? { timeZone } : {}) }).format(d);
  } catch {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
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

/** The Prepay receipt: "MX$1,000 ready now. +MX$150 lands at 18:40." */
export function prepayReceiptWords(
  paidCents: number,
  bonusCents: number,
  currency: string,
  bonusAt: string | null | undefined,
  opts: { timeZone?: string | null; now?: Date; locale?: string | null } = {},
): string {
  const ready = placeProfileWord(opts.locale, "receiptReady", { amount: moneyLabel(paidCents, currency) });
  if (bonusCents <= 0) return ready;
  return `${ready} ${bonusLandsWords(bonusCents, currency, bonusAt, opts)}.`;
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
        label: "Paid",
        amount: moneyLabel(v.paidCents, v.currency),
        words: v.paidPending ? "Processing" : w("partAvailableNow"),
        available: !v.paidPending,
        releaseAt: null,
      },
      {
        key: "bonus",
        label: "Bonus",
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
