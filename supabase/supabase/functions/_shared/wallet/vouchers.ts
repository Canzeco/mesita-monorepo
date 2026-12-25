// Selling vouchers (MESITA-3303, W1b). What a place offers a guest right now;
// the buy is a direct charge on the place's own Stripe Connect account
// (charge model d5a, MESITA-3461) with a saved card or express pay
// (voucher-buy.ts, voucher-card.ts; no Checkout since MESITA-4065). Mesita's
// fee is stored on the row; the charge carries it as Stripe's application
// fee only when money_config.collect_fee is on (fee.ts, MESITA-5548; off by
// default).
//
// The ledger is W1a's (wallet_purchases, wallet_balance); the gate is
// moneyState; the catalog and the rates are money.ts. Nothing here computes
// a price for the client: the client shows what this answers.

// The buy door's half is voucher-open.ts (the refusals, the metadata and
// the row), the basket's voucher-basket.ts, the Credits Limit's reads
// voucher-limit.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { MESITA_FEE_BPS_VOUCHER, MONEY_CURRENCY, type SpecialConfig, VOUCHER_CATALOG, type VoucherBonusBps, voucherBonusCents, voucherPriceCents } from "./money.ts";
import { type PreviewOrderKey, readCashbackRates, readPreviewOrder, readVoucherPrices, voucherBonusFrom } from "./cashback.ts";
import { type MoneyVoucherKey, moneyState, OFF_SALE_VOUCHERS, previewVoucher, SPECIAL_VOUCHER_KEYS, type SpecialVoucherKey, STANDARD_VOUCHER_KEYS, type StandardVoucherKey, type VoucherReason } from "./money-state.ts";
import { type AccountRow, readAccount } from "../business/payments.ts";
import { type PaymentSettings, readSettings } from "../business/payments-settings.ts";
import { readMoneyConfig } from "./money-config.ts";
import { type GuestCheckoutCopy, guestCheckoutCopy } from "./checkout-copy.ts";
import { readCheckoutCopy } from "./checkout-copy-read.ts";
import { readVoucherPlace, type VoucherPlace } from "./wallet.ts";
import { type CreditRoom, hasNoLine, roomPause } from "./credit-room.ts";
import { BASKET_MAX_QTY } from "./voucher-basket.ts";
import { placesAwaitingSignature, readPlaceCreditTerms, readPlaceStandardOutstanding } from "./voucher-limit.ts";
import { moneyLabel } from "../core/money-label.ts";
import { OPEN_ACCOUNT, OPEN_ACCOUNT_STATUS } from "../business/commerce-accounts.ts";
import { flagOn } from "../core/flags.ts";
import { readSpecialOfferInput, specialGateFrom } from "./special.ts";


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
type VoucherOffer = {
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
  vouchers: Record<StandardVoucherKey, boolean>;
  /** The Standard vouchers a guest can buy here now. */
  sell: StandardVoucherKey[];
  /** Every other Standard voucher and why. */
  unavailable: Partial<Record<StandardVoucherKey, VoucherReason>>;
  catalog: Record<StandardVoucherKey, VoucherCatalogLine>;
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
  preview_voucher: StandardVoucherKey | null;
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
  /** MESITA-7247: the credit this guest holds here and the most they may hold
   *  (10 Big vouchers); null signed out or when the read failed. */
  guest_credit: GuestCredit | null;
  /** MESITA-5600 (Genesis B6): the no-refund statement and the invoice line,
   *  each in English and Spanish, from Admin › Translation (defaults
   *  where nothing is saved). voucherOffer sets it; the page and the ticket
   *  print it, so the lawyer's wording needs no deploy. Required since
   *  MESITA-5655: every answer carries it. */
  checkout_copy: GuestCheckoutCopy;
  /** MESITA-7718: the place's Special vouchers. PRESENT ONLY when the client
   *  sent `special: true` AND the Special gate is on (special.ts
   *  specialGate); otherwise the key is absent and the answer is the one an
   *  older client has always read, byte for byte. Nothing above changes with
   *  it: Special never enters `sell`, `catalog`, `stock` or the Prepay flag. */
  special?: SpecialOffer;
};

/** Why a Special voucher is not for sale right now: a voucher reason, or
 *  `sold_out` when no advance has room for a whole one. */
export type SpecialReason = VoucherReason | "sold_out";

/** One Special voucher as the guest reads it (MESITA-7718): the catalog
 *  line, how many whole vouchers of this key the place can still sell
 *  (`left_count`, place_special_left_batch; null when that read failed, and
 *  while an open advance was paid to another owner, special-payee.ts) and
 *  whether it can be bought now. `max_qty` is 0 or 1: a Special voucher is
 *  bought one at a time, and the guest's own limit here can take the one
 *  away. */
export type SpecialOfferRow = VoucherCatalogLine & {
  voucher: SpecialVoucherKey;
  left_count: number | null;
  on_sale: boolean;
  reason: SpecialReason | null;
  max_qty: number;
};

/** The Special part of an offer: one row per Special key, Small then Big. */
export type SpecialOffer = { offers: SpecialOfferRow[] };

/** What the Special part of an offer is built from: special_config, the
 *  whole vouchers left per key (null when unknown) and whether the place has
 *  an open advance paid to another owner (special-payee.ts; true when that
 *  could not be read). */
export type SpecialOfferInput = { config: SpecialConfig; left: Record<SpecialVoucherKey, number> | null; former_owner: boolean };

/** The pure half of the offer: everything but the configured copy, which
 *  voucherOffer reads and adds (MESITA-5655). */
export type VoucherOfferCore = Omit<VoucherOffer, "checkout_copy">;

/** One voucher's stock as the guest reads it. No "few" since MESITA-5583:
 *  the only limit is the place's real capacity (Genesis B4), no invented
 *  scarcity. */
type StockWord = "plenty" | "sold_out";
type OfferStock = Partial<Record<StandardVoucherKey, { state: StockWord; max_qty: number }>>;

/** The place's credit as the guest reads it (MESITA-5583). */
type PlaceCredit = { available_cents: number; limit_cents: number };

/** What one guest holds at a place, gifts sent and purchases still being paid
 *  included, and the most they may hold there (guest_credit_room, MESITA-7247). */
export type GuestCredit = { held_cents: number; limit_cents: number };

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
export function vouchersLeft(room: CreditRoom, lines: Record<StandardVoucherKey, VoucherCatalogLine>): Record<StandardVoucherKey, number> | null {
  if (!room) return null;
  const free = room.limitCents === null ? 0 : Math.max(room.limitCents - room.outstandingCents, 0);
  return Object.fromEntries(
    (Object.keys(lines) as StandardVoucherKey[]).map((k) => [k, lines[k].credit_cents > 0 ? Math.floor(free / lines[k].credit_cents) : 0]),
  ) as Record<StandardVoucherKey, number>;
}

/** THE STOCK THE GUEST SEES (MESITA-5300; MESITA-5583 took "few" out): a
 *  voucher that does not fit is Sold out; max_qty = what fits, within the
 *  basket cap. All the offers share one room, so a basket can
 *  still be refused as a whole (place_cap). A place with no live credit
 *  line has no stock to count, never four Sold out (MESITA-5744): null, as
 *  an unknown room. The guest's own limit here (MESITA-7247) lowers max_qty,
 *  never the state: the place is not sold out. Pure. */
export function offerStock(room: CreditRoom, lines: Record<StandardVoucherKey, VoucherCatalogLine>, guest: GuestCredit | null = null): OfferStock | null {
  if (hasNoLine(room)) return null;
  const left = vouchersLeft(room, lines);
  if (!left) return null;
  const out: OfferStock = {};
  for (const k of SELLING_VOUCHERS) {
    const n = left[k];
    const own = guest && lines[k].credit_cents > 0 ? Math.floor((guest.limit_cents - guest.held_cents) / lines[k].credit_cents) : BASKET_MAX_QTY;
    const cap = Math.min(BASKET_MAX_QTY, own);
    out[k] = { state: n <= 0 ? "sold_out" : "plenty", max_qty: Math.max(Math.min(n, cap), 0) };
  }
  return out;
}

/** MESITA-5744: `no_line` is a place with no approved, live credit line (it
 *  cannot issue credit yet; the guest reads "No offers"), apart from `limit`
 *  (its credit is used up; the guest reads "Sold out"). */
type VouchersPaused = "off" | "stripe" | "paused" | "no_line" | "limit" | null;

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
  state: { vouchers_on_sale: boolean; sell: readonly StandardVoucherKey[]; unavailable: Partial<Record<StandardVoucherKey, VoucherReason>> },
  paused: boolean,
  room: CreditRoom,
  lines: Record<StandardVoucherKey, VoucherCatalogLine>,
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

/** The vouchers a guest can be sold: Small and Big (Medium is off sale
 *  for the MVP, MESITA-6667: OFF_SALE_VOUCHERS). */
const SELLING_VOUCHERS: readonly StandardVoucherKey[] = STANDARD_VOUCHER_KEYS.filter((k) => !OFF_SALE_VOUCHERS.has(k));

/** The catalog in one currency (MESITA-3914); a currency without voucher
 *  prices gets the pesos' lines, and buyRefusal refuses every buy there.
 *  `bonus`: the package's bonus per voucher (the cashback_defaults row,
 *  MESITA-5134) and, in its `prices`, the stored prices (MESITA-5551);
 *  absent, the catalog's fallbacks, the code's seed prices. */
export function catalogLines(currency: string = MONEY_CURRENCY, bonus?: VoucherBonusBps | null): Record<StandardVoucherKey, VoucherCatalogLine> {
  const cur = voucherPriceCents("voucher_200", currency) === null ? MONEY_CURRENCY : currency;
  return Object.fromEntries(STANDARD_VOUCHER_KEYS.map((k) => [k, lineOf(k, cur, bonus)])) as Record<StandardVoucherKey, VoucherCatalogLine>;
}

/** One voucher's line in a currency that sells. */
function lineOf(k: MoneyVoucherKey, cur: string, bonus?: VoucherBonusBps | null): VoucherCatalogLine {
  const price = voucherPriceCents(k, cur, bonus?.prices) ?? 0;
  const bonusCents = voucherBonusCents(k, cur, bonus);
  return {
    price_cents: price,
    bonus_cents: bonusCents,
    credit_cents: price + bonusCents,
    available_after_sec: VOUCHER_CATALOG[k].available_after_sec,
    bonus_after_sec: VOUCHER_CATALOG[k].bonus_after_sec,
  };
}

/** The Special vouchers' lines in one currency (MESITA-7718): each sells at
 *  its Standard size's price (the stored one, `bonus.prices`) with
 *  special_config's bonus (`bonus.special`), floored to the cent. The same
 *  currency fallback as catalogLines. */
export function specialLines(currency: string = MONEY_CURRENCY, bonus?: VoucherBonusBps | null): Record<SpecialVoucherKey, VoucherCatalogLine> {
  const cur = voucherPriceCents("voucher_200", currency) === null ? MONEY_CURRENCY : currency;
  return Object.fromEntries(SPECIAL_VOUCHER_KEYS.map((k) => [k, lineOf(k, cur, bonus)])) as Record<SpecialVoucherKey, VoucherCatalogLine>;
}

/** Every key's line, Standard and Special: what the buy door prices a row
 *  from. Never sent to a client whole. */
export function allLines(currency: string = MONEY_CURRENCY, bonus?: VoucherBonusBps | null): Record<MoneyVoucherKey, VoucherCatalogLine> {
  return { ...catalogLines(currency, bonus), ...specialLines(currency, bonus) };
}

/** The lines an offer holds, by key: its catalog, and its Special rows when
 *  it carries them. What priceChanged and the express total read. Pure. */
export function offerLines(offer: Pick<VoucherOfferCore, "catalog" | "special">): Partial<Record<MoneyVoucherKey, VoucherCatalogLine>> {
  const out: Partial<Record<MoneyVoucherKey, VoucherCatalogLine>> = { ...offer.catalog };
  for (const r of offer.special?.offers ?? []) {
    out[r.voucher] = { price_cents: r.price_cents, bonus_cents: r.bonus_cents, credit_cents: r.credit_cents, available_after_sec: r.available_after_sec, bonus_after_sec: r.bonus_after_sec };
  }
  return out;
}

/** The Special part of an offer (MESITA-7718). Pure. `state` is moneyState's
 *  answer with the gate on; `paused` the admin pause, which stops Special as
 *  it stops every sale. A row is on sale when the switches allow it and at
 *  least one whole voucher is left (an unknown count sells: the buy door
 *  re-checks under its lock).
 *
 *  MESITA-7793: while the place has an open advance paid to another owner
 *  (`input.former_owner`), `left_count` is null in every row. On sale, sold
 *  out and `max_qty` are still answered from the true count: only the number
 *  stays here, because times the voucher's credit it is that advance's open
 *  face. */
export function specialOfferFrom(
  input: SpecialOfferInput,
  state: { sell: readonly SpecialVoucherKey[]; unavailable: Partial<Record<SpecialVoucherKey, VoucherReason>> },
  args: { currency: string; paused: boolean; bonus?: VoucherBonusBps | null; guest?: GuestCredit | null },
): SpecialOffer {
  const lines = specialLines(args.currency, { ...(args.bonus ?? {}), special: input.config });
  return {
    offers: SPECIAL_VOUCHER_KEYS.map((k) => {
      const line = lines[k];
      const left = input.left ? Math.max(0, Math.floor(input.left[k] ?? 0)) : null;
      const reason: SpecialReason | null = !state.sell.includes(k)
        ? state.unavailable[k] ?? "off"
        : args.paused ? "paused" : left === 0 ? "sold_out" : null;
      const own = args.guest && line.credit_cents > 0 ? Math.floor((args.guest.limit_cents - args.guest.held_cents) / line.credit_cents) : 1;
      return { voucher: k, ...line, left_count: input.former_owner ? null : left, on_sale: reason === null, reason, max_qty: reason === null ? Math.max(Math.min(1, own, left ?? 1), 0) : 0 };
    }),
  };
}

export type OfferInput = {
  settings: PaymentSettings;
  account: AccountRow | null;
  /** The key's universe; an account from the other one cannot charge here. */
  livemode: boolean;
  currency: string;
  paused: boolean;
  balance: PlaceBalance | null;
  /** The package's voucher bonuses (MESITA-5134) and stored prices
   *  (MESITA-5551); absent reads the fallbacks. */
  voucherBonus?: VoucherBonusBps;
  /** Room under the place's Credits Limit (MESITA-5134); absent or null
   *  reads as room enough. */
  room?: CreditRoom;
  /** The guest's own limit here (MESITA-7247); absent or null: unknown. */
  guest?: GuestCredit | null;
  /** Admin › Offers' preview order (MESITA-5158), passed through. */
  previewOrder?: PreviewOrderKey[];
  /** MESITA-7718: set only when the client asked for Special AND the gate
   *  is on; then the offer carries `special`. Absent or null: no key. */
  special?: SpecialOfferInput | null;
};

/** The pure half of the offer. */
export function offerFrom(i: OfferInput): VoucherOfferCore {
  const usable = !!i.account && i.account.livemode === i.livemode && i.account.charges_enabled;
  const state = moneyState(
    i.settings,
    { charges_enabled: usable },
    i.balance ? { spendable_cents: i.balance.spendable_cents } : null,
    i.special ? { special: true } : undefined,
  );
  const unavailable = { ...state.unavailable };
  const sell: StandardVoucherKey[] = [];
  for (const k of state.sell) {
    if (i.paused) unavailable[k] = "paused";
    else sell.push(k);
  }
  const catalog = catalogLines(i.currency, i.voucherBonus);
  const onSale = vouchersOnSale(state, i.paused, i.room ?? null, catalog);
  // The guest's offer carries the voucher switches alone; the Mesita Payments switch
  // (MESITA-3396) is already folded into the mark.
  const vouchers = Object.fromEntries(STANDARD_VOUCHER_KEYS.map((k) => [k, i.settings[k] === true])) as Record<StandardVoucherKey, boolean>;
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
    stock: offerStock(i.room ?? null, catalog, i.guest ?? null),
    place_credit: placeCredit(i.room ?? null),
    guest_credit: i.guest ?? null,
    ...(i.special && state.special
      ? { special: specialOfferFrom(i.special, state.special, { currency: i.currency, paused: i.paused, bonus: i.voucherBonus, guest: i.guest ?? null }) }
      : {}),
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
  const { data: next, error: nextError } = await admin.from("wallet_entries").select(`available_at, ${OPEN_ACCOUNT}`)
    .eq("consumer_id", consumerId).eq("place_id", placeId).eq(OPEN_ACCOUNT_STATUS, "open").eq("currency", currency).eq("livemode", livemode)
    .gt("available_at", new Date().toISOString()).order("available_at", { ascending: true }).limit(1);
  if (nextError) throw new Error(`wallet_entries: ${nextError.message}`);
  const at = (next ?? [])[0] as { available_at: string | null } | undefined;
  return { ...sums, next_ready_at: at?.available_at ?? null };
}

/** The vouchers a place's list row sells, as a guest reads them: never an
 *  off-sale voucher. moneyState already leaves them
 *  out; this keeps a row built from anything else honest too. Pure. */
export function guestSell<K extends MoneyVoucherKey>(sell: readonly K[]): K[] {
  return sell.filter((k) => !OFF_SALE_VOUCHERS.has(k));
}

/** The whole offer for one place and one (maybe anonymous) guest. */
export async function voucherOffer(
  admin: SupabaseClient,
  place: VoucherPlace,
  consumerId: string | null,
  livemode: boolean,
  /** MESITA-7718: `special` is the client's marker (`special: true` in the
   *  body) or the buy door asking for a Special voucher. Only then is the
   *  gate read, and only with the gate on does the offer carry `special`.
   *  Absent: not one extra read, and the answer is today's. */
  opts?: { special?: boolean },
): Promise<VoucherOffer> {
  const currency = String(place.currency ?? MONEY_CURRENCY).toLowerCase();
  const [settings, account, config, balance, rates, prices, room, previewOrder, guest, copy, flagOnNow] = await Promise.all([
    readSettings(admin, place.id),
    readAccount(admin, place.id),
    readMoneyConfig(admin),
    readPlaceBalance(admin, consumerId, place.id, currency, livemode),
    readCashbackRates(admin, place.id),
    // MESITA-5551: the stored prices, fresh at every read.
    readVoucherPrices(admin),
    readCreditRoom(admin, place.id, currency, livemode),
    // Never throws: a failed read is the fixed order (MESITA-5158).
    readPreviewOrder(admin),
    readGuestCredit(admin, consumerId, place.id, currency, livemode),
    readCheckoutCopy(admin),
    opts?.special === true ? flagOn(admin, "special_vouchers") : Promise.resolve(false),
  ]);
  const special = specialGateFrom(flagOnNow, config) ? await readSpecialOfferInput(admin, place.id, livemode) : null;
  const offer = offerFrom({
    settings,
    account,
    livemode,
    currency,
    paused: config.buying_paused,
    balance,
    voucherBonus: voucherBonusFrom(rates, prices),
    room,
    guest,
    previewOrder,
    special,
  });
  return { ...offer, checkout_copy: guestCheckoutCopy(copy) };
}

/** The guest's room here, best-effort (MESITA-7247): a failed read is logged
 *  and reads null; wallet_open_purchase re-checks under its lock. */
async function readGuestCredit(admin: SupabaseClient, consumerId: string | null, placeId: string, currency: string, livemode: boolean): Promise<GuestCredit | null> {
  if (!consumerId) return null;
  try {
    const { data, error } = await admin.rpc("guest_credit_room", { p_consumer_id: consumerId, p_place_id: placeId, p_currency: currency, p_livemode: livemode });
    if (error) throw new Error(error.message);
    const row = (Array.isArray(data) ? data[0] : data) as { held_cents?: unknown; limit_cents?: unknown } | null | undefined;
    if (!row || row.limit_cents === null || row.limit_cents === undefined) return null;
    return { held_cents: Math.max(Number(row.held_cents ?? 0), 0), limit_cents: Number(row.limit_cents) };
  } catch (err) {
    console.error("[vouchers] guest_credit_read", JSON.stringify({ place_id: placeId, error: err instanceof Error ? err.message : String(err) }));
    return null;
  }
}

/** The place's room under its Credits Limit, best-effort: a failed read is
 *  logged and reads null (the page still offers; the buy door re-checks). */
async function readCreditRoom(admin: SupabaseClient, placeId: string, currency: string, livemode: boolean): Promise<CreditRoom> {
  try {
    const [outstandingCents, terms, unsigned] = await Promise.all([
      readPlaceStandardOutstanding(admin, placeId, currency, livemode),
      readPlaceCreditTerms(admin, placeId, livemode),
      placesAwaitingSignature(admin, [placeId]),
    ]);
    return { outstandingCents, limitCents: unsigned.has(placeId) ? 0 : terms.limitCents };
  } catch (err) {
    console.error("[vouchers] credit_room_read", JSON.stringify({ place_id: placeId, error: err instanceof Error ? err.message : String(err) }));
    return null;
  }
}

/** "MX$100 voucher" / "US$10 voucher" for the open ones, in the place's
 *  currency (MESITA-3914) and the one money format (MESITA-5616: the card
 *  statement line and the wallet sheet read like the app's screens); the
 *  earned ones by name. `priceCents` is
 *  the price this purchase was opened at (MESITA-5551); absent, the code's
 *  seed price. */
export function voucherName(k: MoneyVoucherKey, currency: string = MONEY_CURRENCY, priceCents?: number): string {
  // MESITA-7718: a Special voucher reads by its price too (the card
  // statement line and the wallet sheet name what was paid, not the kind).
  return `${moneyLabel(priceCents ?? allLines(currency)[k].price_cents, currency)} voucher`;
}

export { MESITA_FEE_BPS_VOUCHER, readVoucherPlace };
export type { VoucherPlace };
