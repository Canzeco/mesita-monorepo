// Selling vouchers (MESITA-3303, W1b). What a place offers a guest right now,
// and the one Checkout that buys a voucher on the place's own Stripe Connect
// account: a direct charge (charge model d5a, MESITA-3461). Mesita's fee is
// stored on the row; the charge carries it as Stripe's application fee only
// when money_config.collect_fee is on (fee.ts, MESITA-5548; off by default).
//
// The ledger is W1a's (wallet_purchases, wallet_balance); the gate is
// moneyState; the catalog and the rates are money.ts. Nothing here computes
// a price for the client: the client shows what this answers.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { moneyLabel } from "../core/money-label.ts";
import { MESITA_FEE_BPS_VOUCHER, MIN_CHARGE_CENTS, MONEY_CURRENCY, VOUCHER_CATALOG, type VoucherBonusBps, voucherBonusCents, currencyForCountry, voucherPriceCents } from "./money.ts";
import { placeFeeBps, voucherFeeCents } from "./fee.ts";
import { type PreviewOrderKey, readCashbackRates, readPreviewOrder, readVoucherPrices, voucherBonusFrom } from "./cashback.ts";
import type { MoneyCode } from "./money-codes.ts";
import { MONEY_VOUCHER_KEYS, type MoneyVoucherKey, moneyState, previewVoucher, type VoucherReason } from "./money-state.ts";
import { type AccountRow, type PaymentSettings, readAccount, readSettings } from "../business/payments.ts";
import { readMoneyConfig } from "./money-config.ts";
import { type GuestCheckoutCopy, guestCheckoutCopy } from "./checkout-copy.ts";
import { readVoucherPlace, type VoucherPlace } from "./wallet.ts";
import { flagOn } from "../core/flags.ts";
import { phoneVerified, signInPhone } from "../consumers/sign-in-code.ts";
import { readWelcomeAccount } from "../consumers/consumer-doc.ts";
import { type CreditRoom, hasNoLine, roomPause } from "./credit-room.ts";
import { readOfferStoryReward } from "../bills/story-reward.ts";

export type PlaceBalance = {
  available_cents: number;
  pending_cents: number;
  held_cents: number;
  spendable_cents: number;
  /** When the next pending credit turns spendable (MESITA-4224: the Offers
   *  page's "Pending $X · ready 6:40 pm"); null with nothing pending. */
  next_ready_at: string | null;
};

/** One catalog line as the client shows it: the price, the bonus, and the
 *  credit the guest ends up with (the sum, so no client adds). MESITA-5145:
 *  "$X to use now · +$Y bonus in 3 hours": the price is spendable after
 *  available_after_sec (0, at once), the bonus after bonus_after_sec. */
export type VoucherCatalogLine = { price_cents: number; bonus_cents: number; credit_cents: number; available_after_sec: number; bonus_after_sec: number };

/** What the place screen's Vouchers tab and the buy door read. */
export type VoucherOffer = {
  test_mode: boolean;
  currency: string;
  charges_enabled: boolean;
  /** Loyalty Cards is On here: new credit can be born. Off never stops a
   *  guest spending what they already hold. */
  loyalty_cards: boolean;
  /** Cash Payments is On here (the owner's switch and the place code). */
  cash: boolean;
  /** The green Mesita Payments mark, moneyState's, before the pause and
   *  the guest's own filters so the place screen and the list rows agree. */
  mesita_pay: boolean;
  /** The owner's switches, as before (MESITA-3299 readers keep working). */
  vouchers: Record<MoneyVoucherKey, boolean>;
  /** The vouchers a guest can buy here now. */
  sell: MoneyVoucherKey[];
  /** Every other voucher and why. */
  unavailable: Partial<Record<MoneyVoucherKey, VoucherReason>>;
  catalog: Record<MoneyVoucherKey, VoucherCatalogLine>;
  /** The signed-in guest's credit at this place; null when anonymous. */
  balance: PlaceBalance | null;
  paused: boolean;
  /** MESITA-5134: the one Prepay flag (moneyState's, plus the admin pause
   *  and the Credits Limit): false hides every Prepay row; Pay stays. */
  vouchers_on_sale: boolean;
  /** Why vouchers_on_sale is false, or null when it is true: `off` (no
   *  voucher switched on), `stripe` (Stripe not charging, or card payments
   *  off), `paused` (the admin pause), `no_line` (no approved, live credit
   *  line: the place cannot issue credit yet, MESITA-5744), `limit` (the
   *  Credits Limit is reached: Sold out). */
  vouchers_paused: VouchersPaused;
  /** The one voucher a preview shows: PREVIEW_ORDER's first in `sell` (this
   *  guest's), or null (MESITA-5134). The fixed order: clients pick with
   *  `preview_order` (previewVoucherOf), not this. */
  preview_voucher: MoneyVoucherKey | null;
  /** MESITA-5158: Admin › Offers' preview order, carried for the client's
   *  previewVoucherOf; absent reads the fixed order. */
  preview_order?: PreviewOrderKey[];
  /** Each selling voucher under the place's Credits Limit: whether it fits
   *  and how many fit in a basket (MESITA-5300). Null when the room is
   *  unknown or the place has no live credit line (MESITA-5744). */
  stock: OfferStock | null;
  /** THE PLACE'S CREDIT, IN MONEY (Pato, 2026-12-04, Genesis B4, MESITA-5583:
   *  "show the place's available credit to the guest"; reverses MESITA-5300's
   *  "never money"): what the place can still issue and its limit, centavos
   *  of `currency`. Null when the room is unknown. */
  place_credit: PlaceCredit | null;
  /** MESITA-5746 (Genesis C1), only while the Welcome rules are on and the
   *  guest is signed in: which of Welcome's three account requirements this
   *  guest lacks (empty = none), so a screen can name them. Welcome reads
   *  `requirements_missing` in `unavailable` while this is not empty and the
   *  guest is still a first-timer here. */
  welcome_missing?: WelcomeRequirement[];
  /** MESITA-5600 (Genesis B6): the no-refund statement and the invoice line,
   *  each in English and Spanish, from money_config.checkout_copy (defaults
   *  where nothing is saved). voucherOffer sets it; the page and the ticket
   *  print it, so the lawyer's wording needs no deploy. Required since
   *  MESITA-5655: every answer carries it. */
  checkout_copy: GuestCheckoutCopy;
  /** MESITA-5960: the place's Story Reward, the guest's Post row: { amount_cents }
   *  while the flag story_reward is on and the place set one (MXN only);
   *  null otherwise. voucherOffer sets it. */
  post_reward?: { amount_cents: number } | null;
};

/** The pure half of the offer: everything but the configured copy, which
 *  voucherOffer reads and adds (MESITA-5655). */
export type VoucherOfferCore = Omit<VoucherOffer, "checkout_copy" | "post_reward">;

/** One voucher's stock as the guest reads it. No "few" since MESITA-5583:
 *  the only limit is the place's real capacity (Genesis B4), no invented
 *  scarcity. */
export type StockWord = "plenty" | "sold_out";
export type OfferStock = Partial<Record<MoneyVoucherKey, { state: StockWord; max_qty: number }>>;

/** The place's credit as the guest reads it (MESITA-5583). */
export type PlaceCredit = { available_cents: number; limit_cents: number };

/** Available = limit − outstanding, never below zero nor above the limit:
 *  the same room the buy door counts (overCreditLimit, wallet_open_purchase)
 *  and the Business Credit page's headline. A null limit issues nothing (the
 *  buy door refuses every buy): 0 of 0. A null room is unknown. Pure. */
export function placeCredit(room: CreditRoom): PlaceCredit | null {
  if (!room) return null;
  const limit = room.limitCents === null ? 0 : Math.max(room.limitCents, 0);
  return { available_cents: Math.min(Math.max(limit - room.outstandingCents, 0), limit), limit_cents: limit };
}

/** How many of each voucher fit in the room, each bought alone (MESITA-5300):
 *  floor((limit − outstanding) / credit), credit being price + bonus, the
 *  same cost overCreditLimit and wallet_open_purchase count. A null limit
 *  fits nothing (the buy door refuses every buy); a null room is unknown.
 *  Pure. */
export function vouchersLeft(room: CreditRoom, lines: Record<MoneyVoucherKey, VoucherCatalogLine>): Record<MoneyVoucherKey, number> | null {
  if (!room) return null;
  const free = room.limitCents === null ? 0 : Math.max(room.limitCents - room.outstandingCents, 0);
  return Object.fromEntries(
    (Object.keys(lines) as MoneyVoucherKey[]).map((k) => [k, lines[k].credit_cents > 0 ? Math.floor(free / lines[k].credit_cents) : 0]),
  ) as Record<MoneyVoucherKey, number>;
}

/** THE STOCK THE GUEST SEES (MESITA-5300; MESITA-5583 took "few" out): a
 *  voucher that does not fit is Sold out; max_qty = what fits, within the
 *  basket cap. All the offers share one room, so a basket can
 *  still be refused as a whole (place_cap). A place with no live credit
 *  line has no stock to count, never four Sold out (MESITA-5744): null, as
 *  an unknown room. Pure. */
export function offerStock(room: CreditRoom, lines: Record<MoneyVoucherKey, VoucherCatalogLine>): OfferStock | null {
  if (hasNoLine(room)) return null;
  const left = vouchersLeft(room, lines);
  if (!left) return null;
  const out: OfferStock = {};
  for (const k of SELLING_VOUCHERS) {
    const n = left[k];
    const cap = BASKET_ONE_ONLY.has(k) ? 1 : BASKET_MAX_QTY;
    out[k] = { state: n <= 0 ? "sold_out" : "plenty", max_qty: Math.max(Math.min(n, cap), 0) };
  }
  return out;
}

/** MESITA-5744: `no_line` is a place with no approved, live credit line (it
 *  cannot issue credit yet; the guest reads "No offers"), apart from `limit`
 *  (its credit is used up; the guest reads "Sold out"). */
export type VouchersPaused = "off" | "stripe" | "paused" | "no_line" | "limit" | null;

export type { CreditRoom };

/** The one Prepay flag and its reason (MESITA-5134). Pure: `state` is
 *  moneyState's, `lines` the catalog in the place's currency. `off` when no
 *  voucher is switched on here (each is its own switch; Cashback never
 *  counts); `stripe` when one is but nothing sells (Stripe not charging,
 *  card payments off, the fee hold). Then the room (roomPause, the list
 *  rows' rule too): `no_line` with no live credit line (MESITA-5744),
 *  `limit` when the cheapest voucher on sale no longer fits. An unknown room
 *  sells. */
export function vouchersOnSale(
  state: { vouchers_on_sale: boolean; sell: readonly MoneyVoucherKey[]; unavailable: Partial<Record<MoneyVoucherKey, VoucherReason>> },
  paused: boolean,
  room: CreditRoom,
  lines: Record<MoneyVoucherKey, VoucherCatalogLine>,
): { vouchers_on_sale: boolean; vouchers_paused: VouchersPaused } {
  if (!state.vouchers_on_sale) {
    const switchedOn = SELLING_VOUCHERS.some((k) => state.sell.includes(k) || (state.unavailable[k] !== undefined && state.unavailable[k] !== "off"));
    return { vouchers_on_sale: false, vouchers_paused: switchedOn ? "stripe" : "off" };
  }
  if (paused) return { vouchers_on_sale: false, vouchers_paused: "paused" };
  const credits = state.sell.map((k) => lines[k].credit_cents);
  const why = roomPause(room, credits.length ? Math.min(...credits) : 0);
  if (why) return { vouchers_on_sale: false, vouchers_paused: why };
  return { vouchers_on_sale: true, vouchers_paused: null };
}

/** The four vouchers a place can switch on. */
const SELLING_VOUCHERS: readonly MoneyVoucherKey[] = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"];

/** The catalog in one currency (MESITA-3914); a currency without voucher
 *  prices gets the pesos' lines, and buyRefusal refuses every buy there.
 *  `bonus`: the package's bonus per voucher (the cashback_defaults row,
 *  MESITA-5134) and, in its `prices`, the stored prices (MESITA-5551);
 *  absent, the catalog's fallbacks, the code's seed prices. */
export function catalogLines(currency: string = MONEY_CURRENCY, bonus?: VoucherBonusBps | null): Record<MoneyVoucherKey, VoucherCatalogLine> {
  const cur = voucherPriceCents("voucher_200", currency) === null ? MONEY_CURRENCY : currency;
  return Object.fromEntries(
    MONEY_VOUCHER_KEYS.map((k) => {
      const price = voucherPriceCents(k, cur, bonus?.prices) ?? 0;
      return [k, {
        price_cents: price,
        bonus_cents: voucherBonusCents(k, cur, bonus),
        credit_cents: price + voucherBonusCents(k, cur, bonus),
        available_after_sec: VOUCHER_CATALOG[k].available_after_sec,
        bonus_after_sec: VOUCHER_CATALOG[k].bonus_after_sec,
      }];
    }),
  ) as Record<MoneyVoucherKey, VoucherCatalogLine>;
}

/** The pesos' catalog (the default currency) at the code's seed prices. */
export const CATALOG_LINES = catalogLines(MONEY_CURRENCY);

/** The connected account's currency, from its country: Stripe's default
 *  currency is not stored, and a MX account settles in pesos. */
export function accountCurrency(account: AccountRow | null): string | null {
  return currencyForCountry(account?.account_country);
}

export type OfferInput = {
  settings: PaymentSettings;
  account: AccountRow | null;
  /** The key's universe; an account from the other one cannot charge here. */
  livemode: boolean;
  currency: string;
  paused: boolean;
  balance: PlaceBalance | null;
  /** Welcome once: this guest already bought one here (MESITA-3854). With
   *  the Welcome rules on (MESITA-5746): bought any credit or paid a bill
   *  here before. */
  welcomeUsed: boolean;
  /** MESITA-5746: the account requirements this guest lacks. Absent while
   *  the Welcome rules are off or the guest is anonymous: no such gate. */
  welcomeMissing?: readonly WelcomeRequirement[];
  /** MESITA-5875: under the Welcome rules a read of the guest's facts
   *  failed; Welcome alone reads `paused` (a moment, not a verdict). */
  welcomeUnread?: boolean;
  /** The package's voucher bonuses (MESITA-5134) and stored prices
   *  (MESITA-5551); absent reads the fallbacks. */
  voucherBonus?: VoucherBonusBps;
  /** Room under the place's Credits Limit (MESITA-5134); absent or null
   *  reads as room enough. */
  room?: CreditRoom;
  /** Admin › Offers' preview order (MESITA-5158), passed through. */
  previewOrder?: PreviewOrderKey[];
};

/** Welcome's three account requirements (Genesis C1, MESITA-5746), in the
 *  order a screen lists them. The fourth, a first time at the place, is
 *  `welcomeUsed`. */
export const WELCOME_REQUIREMENTS = ["phone", "instagram", "photo"] as const;
export type WelcomeRequirement = (typeof WELCOME_REQUIREMENTS)[number];

/** The account facts Welcome reads: the profile's phone and the Auth
 *  account's (verified = the same number, phoneVerified, the answer
 *  consumer-profile-get gives), the typed Instagram handle (nothing verifies
 *  it in Genesis) and the profile photo. */
export type WelcomeAccount = { phone: unknown; authPhone: unknown; instagramHandle: unknown; avatarUrl: unknown };

const filled = (v: unknown): boolean => typeof v === "string" && v.trim().length > 0;

/** Which of the three this account lacks, in WELCOME_REQUIREMENTS' order. Pure. */
export function welcomeMissing(a: WelcomeAccount): WelcomeRequirement[] {
  const has: Record<WelcomeRequirement, boolean> = {
    phone: phoneVerified(a.phone, a.authPhone),
    instagram: filled(a.instagramHandle),
    photo: filled(a.avatarUrl),
  };
  return WELCOME_REQUIREMENTS.filter((k) => !has[k]);
}

const WELCOME_REQUIREMENT_WORDS: Record<WelcomeRequirement, string> = {
  phone: "a verified phone number",
  instagram: "an Instagram handle",
  photo: "a profile photo",
};

/** "Welcome needs a verified phone number and a profile photo": the buy
 *  door's sentence, naming exactly what is missing. Pure. */
export function welcomeRequirementsError(missing: readonly WelcomeRequirement[]): string {
  const words = missing.map((k) => WELCOME_REQUIREMENT_WORDS[k]);
  const list = words.length <= 1 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  return `Welcome needs ${list}`;
}

/** This guest's own block on one voucher at one place, or null: Welcome
 *  once per place ("used", back since MESITA-4645). One rule for the place
 *  screen's offer (offerFrom) and the list rows (guestSell, MESITA-4207).
 *  MESITA-5746: "used" comes first (nothing the guest completes brings a
 *  first time back), then the account requirements. */
export function guestReason(k: MoneyVoucherKey, g: GuestBlocks): "used" | "requirements_missing" | "paused" | null {
  if (k !== "voucher_welcome") return null;
  // MESITA-5875: the facts were not read, so Welcome is neither sold nor
  // refused on them; "paused" is the guest's "for a moment".
  if (g.welcomeUnread) return "paused";
  if (g.welcomeUsed) return "used";
  if (g.welcomeMissing && g.welcomeMissing.length > 0) return "requirements_missing";
  return null;
}

/** The pure half of the offer. */
export function offerFrom(i: OfferInput): VoucherOfferCore {
  const usable = !!i.account && i.account.livemode === i.livemode && i.account.charges_enabled;
  const state = moneyState(
    i.settings,
    { charges_enabled: usable },
    i.balance ? { spendable_cents: i.balance.spendable_cents } : null,
  );
  const unavailable = { ...state.unavailable };
  const sell: MoneyVoucherKey[] = [];
  for (const k of state.sell) {
    if (i.paused) unavailable[k] = "paused";
    else {
      const why = guestReason(k, i);
      if (why) unavailable[k] = why;
      else sell.push(k);
    }
  }
  // WELCOME AND SMALL BOTH SELL (Pato, 2026-11-30, MESITA-5336: "show the
  // four offers ... what if they want to buy multiple small and also the
  // welcome"): MESITA-5134's Welcome-in-Small's-place rule is gone.
  const catalog = catalogLines(i.currency, i.voucherBonus);
  const onSale = vouchersOnSale(state, i.paused, i.room ?? null, catalog);
  // The guest's offer carries the voucher switches alone; the Mesita Payments switch
  // (MESITA-3396) is already folded into the mark.
  const vouchers = Object.fromEntries(MONEY_VOUCHER_KEYS.map((k) => [k, i.settings[k] === true])) as Record<MoneyVoucherKey, boolean>;
  return {
    test_mode: !i.livemode,
    currency: i.currency,
    charges_enabled: usable,
    loyalty_cards: state.loyalty_cards,
    cash: state.cash,
    mesita_pay: state.mesita_pay,
    vouchers,
    sell,
    unavailable,
    catalog,
    balance: i.balance,
    paused: i.paused,
    ...onSale,
    preview_voucher: onSale.vouchers_on_sale ? previewVoucher(sell) : null,
    ...(i.previewOrder ? { preview_order: i.previewOrder } : {}),
    stock: offerStock(i.room ?? null, catalog),
    place_credit: placeCredit(i.room ?? null),
    ...(i.welcomeMissing ? { welcome_missing: [...i.welcomeMissing] } : {}),
  };
}

/** The guest's credit at the place, from the ledger. Null for an anonymous
 *  caller. */
export async function readPlaceBalance(
  admin: SupabaseClient,
  consumerId: string | null,
  placeId: string,
  currency: string,
  livemode: boolean,
): Promise<PlaceBalance | null> {
  if (!consumerId) return null;
  const { data, error } = await admin.rpc("wallet_balance", {
    p_consumer_id: consumerId,
    p_place_id: placeId,
    p_currency: currency,
    p_livemode: livemode,
  });
  if (error) throw new Error(`wallet_balance: ${error.message}`);
  const row = (Array.isArray(data) ? data[0] : data) as Omit<PlaceBalance, "next_ready_at"> | null | undefined;
  const sums = row ?? { available_cents: 0, pending_cents: 0, held_cents: 0, spendable_cents: 0 };
  // Only a guest with pending credit pays the second read (MESITA-4224).
  if (sums.pending_cents <= 0) return { ...sums, next_ready_at: null };
  const { data: next, error: nextError } = await admin.from("wallet_entries").select("available_at")
    .eq("consumer_id", consumerId).eq("place_id", placeId).eq("currency", currency).eq("livemode", livemode)
    .gt("available_at", new Date().toISOString()).order("available_at", { ascending: true }).limit(1);
  if (nextError) throw new Error(`wallet_entries: ${nextError.message}`);
  const at = (next ?? [])[0] as { available_at: string | null } | undefined;
  return { ...sums, next_ready_at: at?.available_at ?? null };
}

/** Welcome is once per guest per place, at any visit (MESITA-3854, Pato: "if
 *  you forget to use the Welcome, you are fucked"): only a Welcome purchase
 *  that is not expired or failed spends it; a paid bill here no longer does.
 *  wallet_purchases_welcome_once_idx enforces the same rule where buys race. */
export async function readWelcomeUsed(admin: SupabaseClient, consumerId: string | null, placeId: string): Promise<boolean> {
  if (!consumerId) return false;
  const { data, error } = await admin.from("wallet_purchases").select("id").eq("consumer_id", consumerId).eq("place_id", placeId)
    .eq("voucher", "voucher_welcome").not("status", "in", "(expired,failed)").limit(1);
  if (error) throw new Error(`wallet_purchases: ${error.message}`);
  return (data ?? []).length > 0;
}

/** One guest's blocks at one place, as offerFrom reads them. `welcomeMissing`
 *  is set only while the Welcome rules are on (MESITA-5746); `welcomeUnread`
 *  only when, under them, a read failed (MESITA-5875). */
export type GuestBlocks = { welcomeUsed: boolean; welcomeMissing?: readonly WelcomeRequirement[]; welcomeUnread?: boolean };

/** Whether the Welcome rules (MESITA-5746, flag `welcome_rules`) are on,
 *  read now. Off, every answer here is the rule from before them. Never
 *  throws: a read that fails reads off, like every flag. */
export async function readWelcomeRules(admin: SupabaseClient): Promise<boolean> {
  try {
    return await flagOn(admin, "welcome_rules");
  } catch {
    return false;
  }
}

/** MESITA-5783: the keyed hash a Welcome purchase stores of the buyer's
 *  verified phone (wallet_purchases.welcome_phone_hash): HMAC-SHA256 of the
 *  E.164 number, 64 lowercase hex. The same number always gives the same
 *  hash, so a second account on that phone finds the first one's Welcome;
 *  the table alone cannot give the number back. The key is derived from the
 *  server's service key under its own label (limitSubjectHash's scheme,
 *  core/limits.ts), so no new secret is needed and no other hash shares it.
 *  Throws without a number or a key; never logs the number. */
export async function welcomePhoneHash(phone: unknown, secret: string = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? ""): Promise<string> {
  const e164 = signInPhone(phone);
  if (!e164) throw new Error("welcomePhoneHash: not a phone number");
  if (!secret) throw new Error("welcomePhoneHash: the service key is required");
  const enc = new TextEncoder();
  const keyBytes = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`welcome-phone:${secret}`)));
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(e164)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** What Welcome reads of the guest's own account (MESITA-5746): the
 *  requirements it lacks now, and (MESITA-5783) the keyed hash of its
 *  verified phone, null while the phone is not verified. */
export type WelcomeFacts = { missing: WelcomeRequirement[]; phoneHash: string | null };

/** The account facts Welcome reads now. The Auth phone is the Auth
 *  account's own, read by id: the caller's session is not needed, so every
 *  offer read gives the same answer. Throws on a failed read: Welcome is
 *  never sold on a fact that was not read. */
export async function readWelcomeFacts(admin: SupabaseClient, consumerId: string): Promise<WelcomeFacts> {
  const [profile, auth] = await Promise.all([
    readWelcomeAccount(admin, consumerId),
    admin.auth.admin.getUserById(consumerId),
  ]);
  if (!profile.ok) throw new Error(`consumers: ${profile.error}`);
  if (auth.error) throw new Error(`auth user: ${auth.error.message}`);
  const authPhone = auth.data?.user?.phone;
  const missing = welcomeMissing({
    phone: profile.phone,
    authPhone,
    instagramHandle: profile.instagramHandle,
    avatarUrl: profile.avatarUrl,
  });
  return { missing, phoneHash: missing.includes("phone") ? null : await welcomePhoneHash(authPhone) };
}

/** The places, of these, where this guest is no longer a first-timer
 *  (MESITA-5746, Genesis C1): a purchase of any voucher there that is paid
 *  or still being paid (not expired or failed: the definition Welcome's
 *  once-per-place index has always used, now for every voucher), or a bill
 *  paid there. A gift received is neither, so it never counts.
 *  MESITA-5783: with `phoneHash`, also a live Welcome there under that hash
 *  on ANY account (only a Welcome row carries one), in the same read.
 *  wallet_open_purchase repeats this under the place's lock. Throws on a
 *  failed read. */
export async function readNotFirstTime(
  admin: SupabaseClient,
  consumerId: string,
  placeIds: readonly string[],
  phoneHash: string | null = null,
): Promise<Set<string>> {
  const ids = [...new Set(placeIds)];
  const purchases = admin.from("wallet_purchases").select("place_id");
  const whose = phoneHash
    ? purchases.or(`consumer_id.eq.${consumerId},welcome_phone_hash.eq.${phoneHash}`)
    : purchases.eq("consumer_id", consumerId);
  const [bought, paid] = await Promise.all([
    whose.in("place_id", ids).not("status", "in", "(expired,failed)"),
    admin.from("pay_bills").select("place_id").eq("consumer_id", consumerId).in("place_id", ids).eq("status", "paid"),
  ]);
  if (bought.error) throw new Error(`wallet_purchases: ${bought.error.message}`);
  if (paid.error) throw new Error(`pay_bills: ${paid.error.message}`);
  return new Set([...(bought.data ?? []), ...(paid.data ?? [])].map((r) => (r as { place_id: string }).place_id));
}

/** The pure half of readWelcomeBlocks: every place of the page gets an
 *  entry, because a missing requirement blocks Welcome everywhere. */
export function welcomeBlocksFrom(
  placeIds: readonly string[],
  missing: readonly WelcomeRequirement[],
  notFirstTime: ReadonlySet<string>,
): Map<string, GuestBlocks> {
  return new Map(placeIds.map((id) => [id, { welcomeUsed: notFirstTime.has(id), welcomeMissing: missing }]));
}

/** MESITA-5746: this guest's Welcome blocks at these places under the
 *  Welcome rules, or null while the rules are off (the caller keeps the rule
 *  from before them). One flag read, the account, then the two ledgers
 *  together (MESITA-5783: the purchases read needs the account's phone
 *  hash). Throws on a failed read. */
export async function readWelcomeBlocks(
  admin: SupabaseClient,
  consumerId: string,
  placeIds: readonly string[],
): Promise<Map<string, GuestBlocks> | null> {
  if (!(await readWelcomeRules(admin))) return null;
  const facts = await readWelcomeFacts(admin, consumerId);
  const notFirstTime = await readNotFirstTime(admin, consumerId, placeIds, facts.phoneHash);
  return welcomeBlocksFrom(placeIds, facts.missing, notFirstTime);
}

/** MESITA-5875: one guest's Welcome blocks at one place, as voucherOffer
 *  reads them. The flag first, then only the rule it names: under the
 *  Welcome rules the four facts and never readWelcomeUsed; off, the one
 *  Welcome purchase read, as before. A failed read under the rules is logged
 *  and reads `welcomeUnread`: Welcome alone is off the offer, the other
 *  vouchers sell. Off, a failed read still throws, as before. */
export async function readOfferWelcome(admin: SupabaseClient, consumerId: string | null, placeId: string): Promise<GuestBlocks> {
  // An anonymous guest: sign-in comes first, no rule to read.
  if (!consumerId) return { welcomeUsed: false };
  try {
    const ruled = await readWelcomeBlocks(admin, consumerId, [placeId]);
    if (ruled) return ruled.get(placeId) ?? { welcomeUsed: false };
  } catch (err) {
    console.error("[vouchers] welcome_read_failed", JSON.stringify({ place_id: placeId, message: err instanceof Error ? err.message : String(err) }));
    return { welcomeUsed: false, welcomeUnread: true };
  }
  return { welcomeUsed: await readWelcomeUsed(admin, consumerId, placeId) };
}

/** The vouchers a place's list row sells, minus this guest's own blocks
 *  (MESITA-4207): Home's and Search's chips agree with the place screen's
 *  Offers. No blocks (anonymous, or a place the guest never bought at)
 *  leaves the place's list as it is. */
export function guestSell(sell: readonly MoneyVoucherKey[], blocks: GuestBlocks | undefined): MoneyVoucherKey[] {
  return blocks ? sell.filter((k) => guestReason(k, blocks) === null) : [...sell];
}

/** The pure half of readGuestBlocks: the guest's live Welcome purchases
 *  (not expired or failed), one row each, grouped by place with
 *  readWelcomeUsed's definition. A place with no purchase row gets no entry
 *  (nothing spent). */
export function guestBlocksFrom(purchases: readonly { place_id: string; voucher: string }[]): Map<string, GuestBlocks> {
  const out = new Map<string, GuestBlocks>();
  for (const p of purchases) {
    const welcomeUsed = (out.get(p.place_id)?.welcomeUsed ?? false) || p.voucher === "voucher_welcome";
    out.set(p.place_id, { welcomeUsed });
  }
  return out;
}

/** This guest's blocks at every place of a list page (MESITA-4207): one
 *  batched read for the page, never one per place. Null for an anonymous
 *  caller or an empty page; a failed read is logged and reads null, so the
 *  page keeps the place-level offers rather than fail. */
export async function readGuestBlocks(
  admin: SupabaseClient,
  consumerId: string | null,
  placeIds: readonly string[],
): Promise<Map<string, GuestBlocks> | null> {
  if (!consumerId || placeIds.length === 0) return null;
  const ids = [...new Set(placeIds)];
  // MESITA-5746: under the Welcome rules the blocks are the four facts.
  try {
    const ruled = await readWelcomeBlocks(admin, consumerId, ids);
    if (ruled) return ruled;
  } catch (err) {
    console.error("[vouchers] guest_blocks_read_failed", JSON.stringify({ message: err instanceof Error ? err.message : String(err), places: ids.length }));
    return null;
  }
  const bought = await admin.from("wallet_purchases").select("id, place_id, voucher").eq("consumer_id", consumerId).in("place_id", ids)
    .eq("voucher", "voucher_welcome").not("status", "in", "(expired,failed)");
  if (bought.error) {
    console.error("[vouchers] guest_blocks_read_failed", JSON.stringify({ message: bought.error.message, places: ids.length }));
    return null;
  }
  return guestBlocksFrom((bought.data ?? []) as { place_id: string; voucher: string }[]);
}

/** List rows with `offers.sell` narrowed to what this guest can buy
 *  (MESITA-4207). `vouchers_up_to_pct` and `mesita_pay` stay the place's. */
export async function withGuestOffers<T extends { id: string; offers: { sell: MoneyVoucherKey[] } }>(
  admin: SupabaseClient | null,
  consumerId: string | null,
  rows: T[],
): Promise<T[]> {
  if (!admin || !consumerId) return rows;
  const blocks = await readGuestBlocks(admin, consumerId, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, offers: { ...r.offers, sell: blocks ? guestSell(r.offers.sell, blocks.get(r.id)) : [...r.offers.sell] } }));
}

/** The whole offer for one place and one (maybe anonymous) guest. */
export async function voucherOffer(
  admin: SupabaseClient,
  place: VoucherPlace,
  consumerId: string | null,
  livemode: boolean,
): Promise<VoucherOffer> {
  const currency = String(place.currency ?? MONEY_CURRENCY).toLowerCase();
  const [settings, account, config, balance, welcome, rates, prices, room, previewOrder, postReward] = await Promise.all([
    readSettings(admin, place.id),
    readAccount(admin, place.id),
    readMoneyConfig(admin),
    readPlaceBalance(admin, consumerId, place.id, currency, livemode),
    // MESITA-5746/5875: the four facts while the Welcome rules are on, the
    // Welcome purchase while they are off; under the rules a failed read
    // takes Welcome alone off the offer.
    readOfferWelcome(admin, consumerId, place.id),
    readCashbackRates(admin, place.id),
    // MESITA-5551: the stored prices, fresh at every read.
    readVoucherPrices(admin),
    readCreditRoom(admin, place.id, currency, livemode),
    // Never throws: a failed read is the fixed order (MESITA-5158).
    readPreviewOrder(admin),
    // MESITA-5960: never throws; null while the flag story_reward is off.
    readOfferStoryReward(admin, place.id, currency),
  ]);
  const offer = offerFrom({
    settings,
    account,
    livemode,
    currency,
    paused: config.buying_paused,
    balance,
    ...welcome,
    voucherBonus: voucherBonusFrom(rates, prices),
    room,
    previewOrder,
  });
  return { ...offer, checkout_copy: guestCheckoutCopy(config.checkout_copy), post_reward: postReward };
}

/** The place's room under its Credits Limit, best-effort: a failed read is
 *  logged and reads null (the page still offers; the buy door re-checks). */
export async function readCreditRoom(admin: SupabaseClient, placeId: string, currency: string, livemode: boolean): Promise<CreditRoom> {
  try {
    const [outstandingCents, terms] = await Promise.all([
      readPlaceOutstanding(admin, placeId, currency, livemode),
      readPlaceCreditTerms(admin, placeId, livemode),
    ]);
    return { outstandingCents, limitCents: terms.limitCents };
  } catch (err) {
    console.error("[vouchers] credit_room_read", JSON.stringify({ place_id: placeId, error: err instanceof Error ? err.message : String(err) }));
    return null;
  }
}

// ── Buying ─────────────────────────────────────────────────────────────────

export type BuyRefusal = { ok: false; status: number; code: MoneyCode; error: string; url?: string; detail?: Record<string, unknown> };
export type BuyOk = { ok: true; url: string; purchase_id: string };

export const REFUSAL_FOR: Record<VoucherReason, { code: MoneyCode; error: string }> = {
  off: { code: "not_available", error: "This place does not sell that voucher" },
  needs_account: { code: "no_account", error: "This place has not connected payments yet" },
  needs_loyalty_cards: { code: "not_available", error: "This place doesn't accept prepayments" },
  not_yet: { code: "not_yet", error: "This voucher is not on sale yet" },
  needs_card_payments: { code: "needs_card_payments", error: "This voucher needs card payments, which are not on yet" },
  needs_instagram: { code: "needs_instagram", error: "This voucher needs the Instagram connection, which is not on yet" },
  paused: { code: "paused", error: "Voucher sales are paused for a moment" },
  used: { code: "welcome_used", error: "You already had your Welcome voucher here" },
  // MESITA-5746: buyRefusal names what is missing (welcomeRequirementsError).
  requirements_missing: { code: "requirements_missing", error: "Welcome needs a verified phone number, an Instagram handle and a profile photo" },
  welcome_first: { code: "welcome_first", error: "Your first one here is Welcome: +50%." },
  needs_visit: { code: "needs_visit", error: "One each visit: pay a bill here by card to buy it again" },
};

/** Why a voucher cannot be bought right now, or null when it can. */
export function buyRefusal(offer: VoucherOfferCore, voucher: MoneyVoucherKey, account: AccountRow | null): BuyRefusal | null {
  if (voucherPriceCents(voucher, offer.currency) === null) {
    return { ok: false, status: 409, code: "currency_mismatch", error: "Vouchers aren't sold in this place's currency" };
  }
  const acctCurrency = accountCurrency(account);
  if (offer.charges_enabled && acctCurrency && acctCurrency !== offer.currency) {
    return { ok: false, status: 409, code: "currency_mismatch", error: "This place's Stripe account does not settle in its currency" };
  }
  if (!offer.sell.includes(voucher)) {
    const reason = offer.unavailable[voucher] ?? "off";
    // MESITA-5746: one code, and the answer names what is missing.
    if (reason === "requirements_missing" && offer.welcome_missing && offer.welcome_missing.length > 0) {
      return {
        ok: false,
        status: 409,
        code: REFUSAL_FOR.requirements_missing.code,
        error: welcomeRequirementsError(offer.welcome_missing),
        detail: { missing: [...offer.welcome_missing] },
      };
    }
    return { ok: false, status: 409, ...REFUSAL_FOR[reason] };
  }
  const min = MIN_CHARGE_CENTS[offer.currency] ?? 0;
  // MESITA-5551: the offer's own line, the stored price.
  if (offer.catalog[voucher].price_cents < min) {
    return { ok: false, status: 409, code: "below_minimum", error: "This amount is below Stripe's minimum charge" };
  }
  return null;
}

/** What a voucher's Stripe object carries: the saved card's PaymentIntent
 *  (MESITA-3552; the Checkout went with MESITA-4065): the receiver reads
 *  mesita_kind and purchase_id. */
export function voucherMetadata(args: {
  purchaseId: string;
  placeId: string;
  consumerId: string;
  voucher: MoneyVoucherKey;
  /** A basket's other units (MESITA-3841): the amounts become the sums,
   *  `basket` the unit count, `basket_items` what is in it. */
  followers?: readonly MoneyVoucherKey[];
  /** The place's currency (MESITA-3914); pesos when left out. */
  currency?: string;
  /** The rows' stored bonus in total (the place's pick, MESITA-4764); absent,
   *  the catalog's defaults. */
  bonusCents?: number;
  /** The rows' stored price in total (MESITA-5551: prices are configuration,
   *  a purchase keeps its own); absent, the code's seed prices. */
  amountCents?: number;
}): Record<string, string> {
  const units = [args.voucher, ...(args.followers ?? [])];
  const lines = catalogLines(args.currency);
  const meta: Record<string, string> = {
    mesita_kind: "wallet_voucher",
    purchase_id: args.purchaseId,
    place_id: args.placeId,
    consumer_id: args.consumerId,
    voucher: args.voucher,
    amount_cents: String(args.amountCents ?? units.reduce((sum, k) => sum + lines[k].price_cents, 0)),
    bonus_cents: String(args.bonusCents ?? units.reduce((sum, k) => sum + lines[k].bonus_cents, 0)),
  };
  if (units.length > 1) {
    meta.basket = String(units.length);
    meta.basket_items = basketItems(units).map((i) => `${i.voucher}x${i.qty}`).join(",").slice(0, 500);
  }
  return meta;
}

// ── The basket (MESITA-3841) ───────────────────────────────────────────────

/** One line of a basket as the client sends it. `expected` (the body's
 *  `expected_cents`, MESITA-5134) is the one unit's price and credit the
 *  guest saw; absent on an old bundle, which priceChanged refuses. */
export type BasketItem = { voucher: MoneyVoucherKey; qty: number; expected?: ExpectedCents | null };
export type ExpectedCents = { price_cents: number; credit_cents: number };

function expectedOf(v: unknown): ExpectedCents | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return Number.isInteger(o.price_cents) && Number.isInteger(o.credit_cents)
    ? { price_cents: o.price_cents as number, credit_cents: o.credit_cents as number }
    : null;
}

/** MESITA-5134, one basket never charges an amount the guest did not see:
 *  every line's expected_cents must equal today's price and credit for one
 *  unit. Null when they all do; else the current lines, which the 409
 *  price_changed answer carries (a line without expected_cents counts as
 *  changed). Pure. */
export function priceChanged(
  items: readonly BasketItem[],
  lines: Record<MoneyVoucherKey, VoucherCatalogLine>,
): Array<{ voucher: MoneyVoucherKey; qty: number; price_cents: number; bonus_cents: number; credit_cents: number }> | null {
  const changed = items.some((i) => {
    const line = lines[i.voucher];
    return !i.expected || i.expected.price_cents !== line.price_cents || i.expected.credit_cents !== line.credit_cents;
  });
  if (!changed) return null;
  return items.map((i) => ({
    voucher: i.voucher,
    qty: i.qty,
    price_cents: lines[i.voucher].price_cents,
    bonus_cents: lines[i.voucher].bonus_cents,
    credit_cents: lines[i.voucher].credit_cents,
  }));
}

/** At most this many of one voucher in a basket (Small and Medium). */
export const BASKET_MAX_QTY = 5;
/** One unit: Welcome (once per guest per place) and
 *  Big (MESITA-5134: MX$15,000 of credit each, against a MX$50,000 Credits
 *  Limit; "One Big per purchase"). */
export const BASKET_ONE_ONLY: ReadonlySet<MoneyVoucherKey> = new Set(["voucher_welcome", "voucher_5000"]);

/** Vouchers that existed and are not sold any more: STORIES ARE GONE (Pato,
 *  2026-11-22, MESITA-4641). Old purchases keep their key; a buy is refused
 *  with `voucher_retired` (409), never a bare bad_body. */
// MESITA-4698: Welcome and VIP are cashback lines now, not vouchers.
// MESITA-5124: Welcome is a voucher again; VIP and Story stay retired.
// MESITA-5455: VIP left the catalog; its key stays here so an old client's
// buy reads voucher_retired, never a bare bad_body.
export const RETIRED_VOUCHERS: ReadonlySet<string> = new Set(["voucher_story", "voucher_vip"]);

/** MESITA-5145: where a buy started, stored on wallet_purchases.origin. */
export type PurchaseOrigin = "pay_bill";

/** The body's optional `origin`: absent or null is none; "pay_bill" is the
 *  Pay Bill offer; anything else is refused (400 bad_body field=origin).
 *  Pure. */
export function parseOrigin(v: unknown): { ok: true; origin: PurchaseOrigin | null } | { ok: false; error: string } {
  if (v === undefined || v === null) return { ok: true, origin: null };
  if (v === "pay_bill") return { ok: true, origin: "pay_bill" };
  return { ok: false, error: "origin must be pay_bill or absent" };
}

/** The request's basket: `items: [{voucher, qty, expected_cents}]`, or the
 *  old one-voucher `voucher` (+ `expected_cents`) as a basket of one. Known
 *  keys, whole qty 1..5, Welcome and Big at most 1, no key twice. A
 *  malformed expected_cents reads as absent (priceChanged refuses it). Pure. */

export function parseBasket(body: { items?: unknown; voucher?: unknown; expected_cents?: unknown }): { ok: true; items: BasketItem[] } | { ok: false; error: string; code?: "voucher_retired" } {
  const asked = body.items === undefined || body.items === null
    ? [body.voucher]
    : Array.isArray(body.items) ? body.items.map((i) => (i ?? {} as Record<string, unknown>).voucher) : [];
  if (asked.some((v) => typeof v === "string" && RETIRED_VOUCHERS.has(v))) {
    return { ok: false, code: "voucher_retired", error: "This offer is no longer available" };
  }
  const isKey = (v: unknown): v is MoneyVoucherKey => typeof v === "string" && (MONEY_VOUCHER_KEYS as readonly string[]).includes(v);
  if (body.items === undefined || body.items === null) {
    if (!isKey(body.voucher)) return { ok: false, error: "voucher must be one of the catalog's keys" };
    return { ok: true, items: [{ voucher: body.voucher, qty: 1, expected: expectedOf(body.expected_cents) }] };
  }
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > MONEY_VOUCHER_KEYS.length) {
    return { ok: false, error: "items must list one to six vouchers" };
  }
  const seen = new Set<string>();
  const items: BasketItem[] = [];
  for (const raw of body.items) {
    const it = (raw ?? {}) as Record<string, unknown>;
    if (!isKey(it.voucher)) return { ok: false, error: "each item's voucher must be one of the catalog's keys" };
    if (seen.has(it.voucher)) return { ok: false, error: "each voucher appears once; use qty" };
    seen.add(it.voucher);
    const max = BASKET_ONE_ONLY.has(it.voucher) ? 1 : BASKET_MAX_QTY;
    if (typeof it.qty !== "number" || !Number.isInteger(it.qty) || it.qty < 1 || it.qty > max) {
      return { ok: false, error: `qty must be a whole number from 1 to ${max}` };
    }
    items.push({ voucher: it.voucher, qty: it.qty, expected: expectedOf(it.expected_cents) });
  }
  return { ok: true, items };
}

/** Catalog order, Welcome first: the lead is the first unit, so Welcome's
 *  once-per-guest index answers on the lead's write exactly as a one-voucher
 *  buy does. Then the sizes. */
const BASKET_ORDER: readonly MoneyVoucherKey[] = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"];

/** The basket as voucher units, one per row to write: the lead first. Pure. */
export function basketUnits(items: readonly BasketItem[]): MoneyVoucherKey[] {
  const sorted = [...items].sort((a, b) => BASKET_ORDER.indexOf(a.voucher) - BASKET_ORDER.indexOf(b.voucher));
  return sorted.flatMap((i) => Array.from({ length: i.qty }, () => i.voucher));
}

/** Units back to lines, in the basket's order. Pure. */
export function basketItems(units: readonly MoneyVoucherKey[]): BasketItem[] {
  const out: BasketItem[] = [];
  for (const k of units) {
    const last = out.find((i) => i.voucher === k);
    if (last) last.qty += 1;
    else out.push({ voucher: k, qty: 1 });
  }
  return out;
}

/** The same basket? Compares units as multisets. Pure. */
export function sameUnits(a: readonly (string | null)[], b: readonly (string | null)[]): boolean {
  if (a.length !== b.length) return false;
  const x = [...a].map(String).sort();
  const y = [...b].map(String).sort();
  return x.every((v, i) => v === y[i]);
}

/** "MX$100 voucher" / "US$10 voucher" for the open ones, in the place's
 *  currency (MESITA-3914) and the one money format (MESITA-5616: the card
 *  statement line and the wallet sheet read like the app's screens); the
 *  earned ones by name. `priceCents` is
 *  the price this purchase was opened at (MESITA-5551); absent, the code's
 *  seed price. */
export function voucherName(k: MoneyVoucherKey, currency: string = MONEY_CURRENCY, priceCents?: number): string {
  switch (k) {
    case "voucher_200":
    case "voucher_1000":
    case "voucher_5000":
      return `${moneyLabel(priceCents ?? catalogLines(currency)[k].price_cents, currency)} voucher`;
    case "voucher_welcome": return "Welcome voucher";
  }
}

export type PurchaseRow = { id: string; status: string; stripe_checkout_session_id: string | null };

/** Would this buy push the place past its Credits Limit (MESITA-3947)? Pure.
 *  `limitCents` is the sum of the place's live credit lines in this
 *  livemode (MESITA-5409, place_credit_limit_info). A null limit (no such
 *  place) refuses: fail closed. A basket (MESITA-3841) counts every unit's
 *  credit, bonus included. */
export function overCreditLimit(
  outstandingCents: number,
  voucher: MoneyVoucherKey | readonly MoneyVoucherKey[],
  limitCents: number | null,
  currency: string = MONEY_CURRENCY,
  bonus?: VoucherBonusBps | null,
): boolean {
  if (limitCents === null) return true;
  const keys: readonly MoneyVoucherKey[] = typeof voucher === "string" ? [voucher] : voucher;
  const lines = catalogLines(currency, bonus);
  return outstandingCents + keys.reduce((sum, k) => sum + lines[k].credit_cents, 0) > limitCents;
}

/** MESITA-5409: the place's limit (Σ its live credit lines) and Mesita's fee
 *  for it, in one livemode, from place_credit_limit_info. limitCents null =
 *  no such place (the buy refuses); feeBps falls back to the constant. */
export async function readPlaceCreditTerms(
  admin: SupabaseClient,
  placeId: string,
  livemode: boolean,
): Promise<{ limitCents: number | null; feeBps: number }> {
  const { data, error } = await admin.rpc("place_credit_limit_info", { p_place_id: placeId, p_livemode: livemode });
  if (error) throw new Error(`place_credit_limit_info: ${error.message}`);
  const info = (data ?? null) as { limit_cents?: unknown; fee_bps?: unknown } | null;
  const limit = info?.limit_cents;
  return {
    limitCents: limit === null || limit === undefined ? null : Number(limit),
    feeBps: placeFeeBps(info?.fee_bps),
  };
}

/** The place's outstanding credit, Available plus Pending, every guest. */
export async function readPlaceOutstanding(admin: SupabaseClient, placeId: string, currency: string, livemode: boolean): Promise<number> {
  const { data, error } = await admin.rpc("wallet_place_outstanding", { p_place_id: placeId, p_currency: currency, p_livemode: livemode });
  if (error) throw new Error(`wallet_place_outstanding: ${error.message}`);
  return typeof data === "number" ? data : Number(data ?? 0);
}

/** The Credits Limit, then one `opening` row under the guest's request_id;
 *  the Checkout path and the saved-card path (MESITA-3552) both start here.
 *  `duplicate`: the request_id (or Welcome's once-per-guest index) already
 *  has a row; the caller resumes it. MESITA-5848: `twinId` when the guest
 *  already has an OPEN purchase of the same units at the place under another
 *  request_id (a reload or a restart forgot the id): wallet_open_purchase
 *  wrote nothing, and the caller resumes that purchase instead.
 *
 *  A basket (MESITA-3841): `followers` are the other voucher units, one row
 *  each, pointing to the lead (basket_lead_id, no request_id: a retry finds
 *  them by the lead). All or nothing.
 *
 *  MESITA-5134: the check and the rows are ONE database call,
 *  wallet_open_purchase, under a per-place advisory lock, and
 *  wallet_place_outstanding counts the credit of purchases still being paid
 *  (opening or open, for their own pay window plus 20 minutes), so two buys
 *  at once can never both pass the limit. A quick read here first answers the common refusal
 *  without the lock. The bonus is the package's now, stored on the row, so a
 *  later change never moves a bought voucher; the price too (MESITA-5551:
 *  the stored price of this moment, kept on the row). */
export async function openPurchaseRow(
  admin: SupabaseClient,
  args: {
    consumerId: string;
    place: VoucherPlace;
    account: AccountRow;
    voucher: MoneyVoucherKey;
    currency: string;
    requestId: string;
    livemode: boolean;
    followers?: readonly MoneyVoucherKey[];
    /** MESITA-4384: card (default) | express, on the lead and every follower. */
    paySource?: "card" | "express";
    /** MESITA-5145: where the buy started (pay_bill = the Pay Bill offer). */
    origin?: PurchaseOrigin | null;
    /** MESITA-5551: the catalog the guest's expected_cents were checked
     *  against (the offer's). The prices are read again here, for the rows;
     *  a save between the two reads answers 409 price_changed, so a row is
     *  never opened at a price the guest did not see. Absent: no check. */
    seen?: Record<MoneyVoucherKey, Pick<VoucherCatalogLine, "price_cents" | "credit_cents">>;
    /** MESITA-5659: the minutes the guest has to pay
     *  (money_config.guest_pay_window_minutes, read by the caller for this
     *  buy). Kept on the lead and every follower, so a later save in Admin ›
     *  Offers never shortens a payment already started. Absent: the rows
     *  store none and read ten minutes (purchasePayWindowMs). */
    payWindowMinutes?: number;
  },
): Promise<{ ok: true; duplicate: false; purchaseId: string } | { ok: true; duplicate: true; twinId?: string } | BuyRefusal> {
  const followers = args.followers ?? [];
  const [outstanding, terms, rates, prices, welcomeRules] = await Promise.all([
    readPlaceOutstanding(admin, args.place.id, args.currency, args.livemode),
    readPlaceCreditTerms(admin, args.place.id, args.livemode),
    readCashbackRates(admin, args.place.id),
    // MESITA-5551: the stored prices; a failed read refuses the buy.
    readVoucherPrices(admin),
    // MESITA-5746: only a basket with a Welcome asks.
    [args.voucher, ...followers].includes("voucher_welcome") ? readWelcomeRules(admin) : false,
  ]);
  const limit = terms.limitCents;
  const bonus = voucherBonusFrom(rates, prices);
  const lines = catalogLines(args.currency, bonus);
  if (args.seen) {
    const seen = args.seen;
    const moved = priceChanged(
      basketItems([args.voucher, ...followers]).map((i) => ({ ...i, expected: seen[i.voucher] })),
      lines,
    );
    if (moved) {
      return { ok: false, status: 409, code: "price_changed", error: "Prices here changed. Check the new amounts.", detail: { lines: moved } };
    }
  }
  // MESITA-5300: the basket as a whole does not fit the place's room.
  const capped = { ok: false as const, status: 409, code: "place_cap" as const, error: "Not that many left. Try fewer." };
  if (overCreditLimit(outstanding, [args.voucher, ...followers], limit, args.currency, bonus)) return capped;
  // MESITA-5783: under the Welcome rules a Welcome purchase carries the
  // keyed hash of the buyer's verified phone as it is at this moment; the
  // locked call refuses a second live Welcome here on that phone (any
  // account) and writes the hash on the Welcome row. A phone no longer
  // verified since the offer refuses as the door would have.
  let phoneHash: string | null = null;
  if (welcomeRules) {
    const facts = await readWelcomeFacts(admin, args.consumerId);
    if (facts.missing.length > 0 || !facts.phoneHash) {
      const missing = facts.missing.length > 0 ? facts.missing : (["phone"] as WelcomeRequirement[]);
      return { ok: false, status: 409, code: REFUSAL_FOR.requirements_missing.code, error: welcomeRequirementsError(missing), detail: { missing } };
    }
    phoneHash = facts.phoneHash;
  }
  const row = (k: MoneyVoucherKey) => ({
    consumer_id: args.consumerId,
    place_id: args.place.id,
    amount_cents: lines[k].price_cents,
    currency: args.currency,
    livemode: args.livemode,
    stripe_account_id: args.account.stripe_account_id,
    voucher: k,
    bonus_cents: lines[k].bonus_cents,
    // MESITA-5409: the place's fee, priced before the lock (the limit is re-read inside it).
    application_fee_cents: voucherFeeCents(k, args.currency, terms.feeBps, prices),
    pay_source: args.paySource === "express" ? "express" : "card",
    pay_with: args.paySource === "express" ? "express" : null,
  });
  const { data, error } = await admin.rpc("wallet_open_purchase", {
    p_lead: {
      ...row(args.voucher),
      request_id: args.requestId,
      ...(args.origin ? { origin: args.origin } : {}),
      // MESITA-5659: the lead's window is every row's (one PaymentIntent).
      ...(args.payWindowMinutes !== undefined ? { pay_window_minutes: args.payWindowMinutes } : {}),
      // MESITA-5746: asks the function to repeat the first-timer check for
      // the basket's Welcome inside the place's lock.
      ...(welcomeRules ? { welcome_rules: true } : {}),
      // MESITA-5783: the phone's hash, never the number.
      ...(phoneHash ? { welcome_phone_hash: phoneHash } : {}),
    },
    p_followers: followers.map(row),
    p_limit_cents: limit,
  });
  if (error) throw new Error(`wallet_open_purchase: ${error.message}`);
  const res = (data ?? {}) as { ok?: boolean; code?: string; purchase_id?: string };
  if (res.ok && typeof res.purchase_id === "string") return { ok: true, duplicate: false, purchaseId: res.purchase_id };
  // MESITA-5848: an open twin names its lead; the guest's own request_id does not.
  if (res.code === "duplicate") return typeof res.purchase_id === "string" ? { ok: true, duplicate: true, twinId: res.purchase_id } : { ok: true, duplicate: true };
  if (res.code === "place_cap") return capped;
  // Welcome's once-per-guest index on a follower (another tap bought it
  // meanwhile); under the Welcome rules (MESITA-5746), a guest who bought
  // or paid here between the offer and the lock, or (MESITA-5783) whose
  // phone already holds this place's Welcome on another account.
  if (res.code === "welcome_used") return { ok: false, status: 409, ...REFUSAL_FOR.used };
  throw new Error(`wallet_open_purchase: ${res.code ?? "unknown"}`);
}

/** MESITA-5134: the Credits Limit again when a voucher settles. A payment
 *  that lands over the limit is KEPT (the guest paid; refusing it after the
 *  charge would be worse) and logged; the next sale is refused with
 *  place_cap. Pure. */
export function settledOverLimit(outstandingCents: number, limitCents: number | null): boolean {
  return limitCents !== null && outstandingCents > limitCents;
}

/** The settlement re-check, best-effort: reads the place's outstanding
 *  credit and limit after the credit landed and logs an over-limit
 *  settlement; never throws (the credit already stands). */
export async function recheckLimitAtSettle(admin: SupabaseClient, purchaseId: string): Promise<boolean> {
  try {
    const { data, error } = await admin.from("wallet_purchases").select("place_id, currency, livemode").eq("id", purchaseId).maybeSingle();
    if (error || !data) return false;
    const row = data as { place_id: string; currency: string; livemode: boolean };
    const [outstanding, terms] = await Promise.all([
      readPlaceOutstanding(admin, row.place_id, row.currency, row.livemode),
      readPlaceCreditTerms(admin, row.place_id, row.livemode),
    ]);
    const limit = terms.limitCents;
    const over = settledOverLimit(outstanding, limit);
    if (over) {
      console.error("[vouchers] settled_over_limit", JSON.stringify({ purchase_id: purchaseId, place_id: row.place_id, outstanding_cents: outstanding, limit_cents: limit }));
    }
    return over;
  } catch (err) {
    console.error("[vouchers] settle_limit_recheck", JSON.stringify({ purchase_id: purchaseId, error: err instanceof Error ? err.message : String(err) }));
    return false;
  }
}

export { MESITA_FEE_BPS_VOUCHER, readVoucherPlace };
export type { VoucherPlace };
