// Selling vouchers (MESITA-3303, W1b). What a place offers a guest right now,
// and the one Checkout that buys a voucher on the place's own Stripe Connect
// account: a direct charge with no application fee (charge model d5a,
// MESITA-3461); Mesita's fee is stored on the row and billed to the place apart.
//
// The ledger is W1a's (wallet_purchases, wallet_balance); the gate is
// moneyState; the catalog and the rates are money.ts. Nothing here computes
// a price for the client: the client shows what this answers.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { moneyText } from "./pay.ts";
import { MESITA_FEE_BPS_VOUCHER, MIN_CHARGE_CENTS, MONEY_CURRENCY, VOUCHER_CATALOG, type VoucherBonusBps, voucherBonusCents, voucherFeeCents, currencyForCountry, voucherPriceCents } from "./money.ts";
import { type PreviewOrderKey, readCashbackRates, readPreviewOrder, voucherBonusFrom } from "./cashback.ts";
import type { MoneyCode } from "./money-codes.ts";
import { MONEY_VOUCHER_KEYS, type MoneyVoucherKey, moneyState, previewVoucher, type VoucherReason } from "./money-state.ts";
import { type AccountRow, type PaymentSettings, readAccount, readSettings } from "./payments.ts";
import { readMoneyConfig } from "./money-config.ts";
import { readVipStanding, type VipGuestRow } from "./consumer-doc.ts";
import { readVoucherPlace, type VoucherPlace } from "./wallet.ts";
import { PER_VISIT_VOUCHERS, type PerVisitVoucher, perVisitSpent, readVisitCount, VISIT_STATUSES } from "./visits.ts";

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
   *  off), `paused` (the admin pause), `limit` (the Credits Limit is reached). */
  vouchers_paused: VouchersPaused;
  /** The one voucher a preview shows: PREVIEW_ORDER's first in `sell` (this
   *  guest's), or null (MESITA-5134). The fixed order: clients pick with
   *  `preview_order` (previewVoucherOf), not this. */
  preview_voucher: MoneyVoucherKey | null;
  /** MESITA-5158: Admin › Offers' preview order, carried for the client's
   *  previewVoucherOf; absent reads the fixed order. */
  preview_order?: PreviewOrderKey[];
  /** MESITA-5300: each selling voucher's stock under the place's Credits
   *  Limit, as a word and how many fit in a basket, never a count or money
   *  (they would reveal what the place owes). Null when the room is unknown. */
  stock: OfferStock | null;
};

/** One voucher's stock as the guest reads it (MESITA-5300). */
export type StockWord = "plenty" | "few" | "sold_out";
export type OfferStock = Partial<Record<MoneyVoucherKey, { state: StockWord; max_qty: number }>>;

/** Fewer than this many fitting reads "Few left" (MESITA-5300). */
export const FEW_LEFT_BELOW = 5;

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

/** THE STOCK THE GUEST SEES (Pato, 2026-11-30, MESITA-5300: "the stock is not
 *  unlimited … like it's not unlimited but we have a lot"): Plenty left,
 *  Few left (fewer than FEW_LEFT_BELOW fit), Sold out; max_qty = what fits,
 *  within the basket cap. All the offers share one room, so a basket can
 *  still be refused as a whole (place_cap). Pure. */
export function offerStock(room: CreditRoom, lines: Record<MoneyVoucherKey, VoucherCatalogLine>): OfferStock | null {
  const left = vouchersLeft(room, lines);
  if (!left) return null;
  const out: OfferStock = {};
  for (const k of SELLING_VOUCHERS) {
    const n = left[k];
    const cap = BASKET_ONE_ONLY.has(k) ? 1 : BASKET_MAX_QTY;
    out[k] = { state: n <= 0 ? "sold_out" : n < FEW_LEFT_BELOW ? "few" : "plenty", max_qty: Math.max(Math.min(n, cap), 0) };
  }
  return out;
}

export type VouchersPaused = "off" | "stripe" | "paused" | "limit" | null;

/** Room under the place's Credits Limit: what guests hold now (money in
 *  flight included, wallet_place_outstanding) and the limit; null when the
 *  read failed (the buy door re-checks, so the page still offers). */
export type CreditRoom = { outstandingCents: number; limitCents: number | null } | null;

/** The one Prepay flag and its reason (MESITA-5134). Pure: `state` is
 *  moneyState's, `lines` the catalog in the place's currency. `off` when no
 *  voucher is switched on here (each is its own switch; Cashback never
 *  counts); `stripe` when one is but nothing sells (Stripe not charging,
 *  card payments off, the fee hold). Under the limit means the cheapest
 *  voucher on sale still fits. */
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
  if (room) {
    const credits = state.sell.filter((k) => k !== "voucher_vip").map((k) => lines[k].credit_cents);
    const cheapest = credits.length ? Math.min(...credits) : 0;
    if (room.limitCents === null || room.outstandingCents + cheapest > room.limitCents) {
      return { vouchers_on_sale: false, vouchers_paused: "limit" };
    }
  }
  return { vouchers_on_sale: true, vouchers_paused: null };
}

/** The four vouchers a place can switch on (VIP stays off). */
const SELLING_VOUCHERS: readonly MoneyVoucherKey[] = ["voucher_welcome", "voucher_200", "voucher_1000", "voucher_5000"];

/** The catalog in one currency (MESITA-3914); a currency without voucher
 *  prices gets the pesos' lines, and buyRefusal refuses every buy there.
 *  `bonus`: the package's bonus per voucher (the cashback_defaults row,
 *  MESITA-5134); absent, the catalog's fallbacks. */
export function catalogLines(currency: string = MONEY_CURRENCY, bonus?: VoucherBonusBps | null): Record<MoneyVoucherKey, VoucherCatalogLine> {
  const cur = voucherPriceCents("voucher_200", currency) === null ? MONEY_CURRENCY : currency;
  return Object.fromEntries(
    MONEY_VOUCHER_KEYS.map((k) => {
      const price = voucherPriceCents(k, cur) ?? 0;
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

/** The pesos' catalog (the default currency). */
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
  /** Welcome once: this guest already bought one here (MESITA-3854). */
  welcomeUsed: boolean;
  /** VIP, one each new visit (MESITA-3463): true when this guest
   *  already bought one here for every visit they made. Absent reads false. */
  perVisitUsed?: Partial<Record<PerVisitVoucher, boolean>>;
  /** The place has a place code, so the waiter's charge can open (MESITA-3545). */
  hasPlaceCode?: boolean;
  /** The package's voucher bonuses (MESITA-5134); absent reads the fallbacks. */
  voucherBonus?: VoucherBonusBps;
  /** Room under the place's Credits Limit (MESITA-5134); absent or null
   *  reads as room enough. */
  room?: CreditRoom;
  /** Admin › Offers' preview order (MESITA-5158), passed through. */
  previewOrder?: PreviewOrderKey[];
};

/** This guest's own block on one voucher at one place, or null: Welcome
 *  once per place ("used", back since MESITA-4645), a per-visit voucher one
 *  each new visit ("needs_visit"). One rule for the place screen's offer (offerFrom) and
 *  the list rows (guestSell, MESITA-4207). */
export function guestReason(
  k: MoneyVoucherKey,
  g: { welcomeUsed: boolean; perVisitUsed?: Partial<Record<PerVisitVoucher, boolean>> },
): "used" | "needs_visit" | null {
  if (k === "voucher_welcome" && g.welcomeUsed) return "used";
  if (g.perVisitUsed?.[k as PerVisitVoucher]) return "needs_visit";
  return null;
}

/** The pure half of the offer. */
export function offerFrom(i: OfferInput): VoucherOffer {
  const usable = !!i.account && i.account.livemode === i.livemode && i.account.charges_enabled;
  const state = moneyState(
    { ...i.settings, has_place_code: i.hasPlaceCode === true },
    { charges_enabled: usable, fee_hold: usable && i.account?.fee_hold === true },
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
  // WELCOME IN SMALL'S PLACE (MESITA-5134): Welcome is the guest's first
  // Small, so while it is on sale to this guest Small is not, and a basket
  // holds Welcome or Small, never both. Signed out reads unbought. Where the
  // place has Welcome off (or this guest used it), Small sells as usual.
  if (sell.includes("voucher_welcome") && sell.includes("voucher_200")) {
    sell.splice(sell.indexOf("voucher_200"), 1);
    unavailable.voucher_200 = "welcome_first";
  }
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

/** The per-visit vouchers, one each new visit (MESITA-3463): each is spent
 *  when the guest's live purchases of it here (not expired or failed)
 *  outnumber their visits here (visits.ts). */
export async function readPerVisitUsed(
  admin: SupabaseClient,
  consumerId: string | null,
  placeId: string,
): Promise<Partial<Record<PerVisitVoucher, boolean>>> {
  if (!consumerId) return {};
  const [visits, bought] = await Promise.all([
    readVisitCount(admin, consumerId, placeId),
    admin.from("wallet_purchases").select("id, voucher").eq("consumer_id", consumerId).eq("place_id", placeId)
      .in("voucher", [...PER_VISIT_VOUCHERS]).not("status", "in", "(expired,failed)"),
  ]);
  if (bought.error) throw new Error(`wallet_purchases: ${bought.error.message}`);
  const rows = (bought.data ?? []) as Array<{ id: string; voucher: string }>;
  const out: Partial<Record<PerVisitVoucher, boolean>> = {};
  for (const k of PER_VISIT_VOUCHERS) {
    out[k] = perVisitSpent(rows.filter((r) => r.voucher === k).length, visits);
  }
  return out;
}

/** One guest's blocks at one place, as offerFrom reads them. */
export type GuestBlocks = { welcomeUsed: boolean; perVisitUsed: Partial<Record<PerVisitVoucher, boolean>> };

/** The vouchers a place's list row sells, minus this guest's own blocks
 *  (MESITA-4207): Home's and Search's chips agree with the place screen's
 *  Offers. No blocks (anonymous, or a place the guest never bought at)
 *  leaves the place's list as it is, Welcome in Small's place included. */
export function guestSell(sell: readonly MoneyVoucherKey[], blocks: GuestBlocks | undefined): MoneyVoucherKey[] {
  const out = blocks ? sell.filter((k) => guestReason(k, blocks) === null) : [...sell];
  return welcomeInSmallsPlace(out);
}

/** WELCOME IN SMALL'S PLACE (MESITA-5134): while Welcome is on sale to this
 *  guest, Small is not (Welcome is the guest's first Small). Pure. */
export function welcomeInSmallsPlace(sell: readonly MoneyVoucherKey[]): MoneyVoucherKey[] {
  return sell.includes("voucher_welcome") ? sell.filter((k) => k !== "voucher_200") : [...sell];
}

/** The pure half of readGuestBlocks: the guest's live purchases (not expired
 *  or failed) of Welcome and the per-visit vouchers, and their visits
 *  (visits.ts), one row each, grouped by place with readWelcomeUsed's and
 *  readPerVisitUsed's definitions. A place
 *  with no purchase row gets no entry (nothing spent). */
export function guestBlocksFrom(
  purchases: readonly { place_id: string; voucher: string }[],
  visits: readonly { place_id: string }[],
): Map<string, GuestBlocks> {
  const visitCount = new Map<string, number>();
  for (const v of visits) visitCount.set(v.place_id, (visitCount.get(v.place_id) ?? 0) + 1);
  const bought = new Map<string, Map<string, number>>();
  for (const p of purchases) {
    const byVoucher = bought.get(p.place_id) ?? new Map<string, number>();
    byVoucher.set(p.voucher, (byVoucher.get(p.voucher) ?? 0) + 1);
    bought.set(p.place_id, byVoucher);
  }
  const out = new Map<string, GuestBlocks>();
  for (const [placeId, byVoucher] of bought) {
    const visitsHere = visitCount.get(placeId) ?? 0;
    const perVisitUsed: Partial<Record<PerVisitVoucher, boolean>> = {};
    for (const k of PER_VISIT_VOUCHERS) perVisitUsed[k] = perVisitSpent(byVoucher.get(k) ?? 0, visitsHere);
    out.set(placeId, { welcomeUsed: (byVoucher.get("voucher_welcome") ?? 0) > 0, perVisitUsed });
  }
  return out;
}

/** This guest's blocks at every place of a list page (MESITA-4207): two
 *  batched reads for the page, never one per place. Null for an anonymous
 *  caller or an empty page; a failed read is logged and reads null, so the
 *  page keeps the place-level offers rather than fail. */
export async function readGuestBlocks(
  admin: SupabaseClient,
  consumerId: string | null,
  placeIds: readonly string[],
): Promise<Map<string, GuestBlocks> | null> {
  if (!consumerId || placeIds.length === 0) return null;
  const ids = [...new Set(placeIds)];
  const [bought, visits] = await Promise.all([
    admin.from("wallet_purchases").select("id, place_id, voucher").eq("consumer_id", consumerId).in("place_id", ids)
      .in("voucher", ["voucher_welcome", ...PER_VISIT_VOUCHERS]).not("status", "in", "(expired,failed)"),
    admin.from("wallet_payments").select("place_id").eq("consumer_id", consumerId).in("place_id", ids)
      .gt("card_cents", 0).in("status", [...VISIT_STATUSES]),
  ]);
  const error = bought.error ?? visits.error;
  if (error) {
    console.error("[vouchers] guest_blocks_read_failed", JSON.stringify({ message: error.message, places: ids.length }));
    return null;
  }
  return guestBlocksFrom(
    (bought.data ?? []) as { place_id: string; voucher: string }[],
    (visits.data ?? []) as { place_id: string }[],
  );
}

/** List rows with `offers.sell` narrowed to what this guest can buy
 *  (MESITA-4207). `vouchers_up_to_pct` and `mesita_pay` stay the place's. */
export async function withGuestOffers<T extends { id: string; offers: { sell: MoneyVoucherKey[] } }>(
  admin: SupabaseClient | null,
  consumerId: string | null,
  rows: T[],
): Promise<T[]> {
  if (!admin || !consumerId) return rows.map((r) => ({ ...r, offers: { ...r.offers, sell: welcomeInSmallsPlace(r.offers.sell) } }));
  const blocks = await readGuestBlocks(admin, consumerId, rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, offers: { ...r.offers, sell: blocks ? guestSell(r.offers.sell, blocks.get(r.id)) : welcomeInSmallsPlace(r.offers.sell) } }));
}

/** The whole offer for one place and one (maybe anonymous) guest. */
export async function voucherOffer(
  admin: SupabaseClient,
  place: VoucherPlace,
  consumerId: string | null,
  livemode: boolean,
): Promise<VoucherOffer> {
  const currency = String(place.currency ?? MONEY_CURRENCY).toLowerCase();
  const [settings, account, config, balance, welcomeUsed, perVisitUsed, code, rates, room, previewOrder] = await Promise.all([
    readSettings(admin, place.id),
    readAccount(admin, place.id),
    readMoneyConfig(admin),
    readPlaceBalance(admin, consumerId, place.id, currency, livemode),
    readWelcomeUsed(admin, consumerId, place.id),
    readPerVisitUsed(admin, consumerId, place.id),
    admin.from("place_waiters").select("place_id").eq("place_id", place.id).is("removed_at", null).limit(1).maybeSingle(),
    readCashbackRates(admin, place.id),
    readCreditRoom(admin, place.id, currency, livemode),
    // Never throws: a failed read is the fixed order (MESITA-5158).
    readPreviewOrder(admin),
  ]);
  // A failed read reads no code: Offers never advertises 2% it cannot honour.
  if (code.error) console.error("[vouchers] place_code_read", JSON.stringify({ place_id: place.id, error: code.error.message }));
  return offerFrom({
    settings,
    account,
    livemode,
    currency,
    paused: config.buying_paused,
    balance,
    welcomeUsed,
    perVisitUsed,
    hasPlaceCode: !code.error && !!code.data,
    voucherBonus: voucherBonusFrom(rates),
    room,
    previewOrder,
  });
}

/** The place's room under its Credits Limit, best-effort: a failed read is
 *  logged and reads null (the page still offers; the buy door re-checks). */
export async function readCreditRoom(admin: SupabaseClient, placeId: string, currency: string, livemode: boolean): Promise<CreditRoom> {
  try {
    const [outstandingCents, limitCents] = await Promise.all([
      readPlaceOutstanding(admin, placeId, currency, livemode),
      readPlaceCreditLimit(admin, placeId),
    ]);
    return { outstandingCents, limitCents };
  } catch (err) {
    console.error("[vouchers] credit_room_read", JSON.stringify({ place_id: placeId, error: err instanceof Error ? err.message : String(err) }));
    return null;
  }
}

// ── Buying ─────────────────────────────────────────────────────────────────

export type BuyRefusal = { ok: false; status: number; code: MoneyCode; error: string; url?: string };
export type BuyOk = { ok: true; url: string; purchase_id: string };

export const REFUSAL_FOR: Record<VoucherReason, { code: MoneyCode; error: string }> = {
  off: { code: "not_available", error: "This place does not sell that voucher" },
  needs_account: { code: "no_account", error: "This place has not connected payments yet" },
  needs_loyalty_cards: { code: "not_available", error: "This place doesn't accept prepayments" },
  needs_billing: { code: "not_available", error: "This place doesn't accept prepayments right now" },
  not_yet: { code: "not_yet", error: "This voucher is not on sale yet" },
  needs_card_payments: { code: "needs_card_payments", error: "This voucher needs card payments, which are not on yet" },
  needs_instagram: { code: "needs_instagram", error: "This voucher needs the Instagram connection, which is not on yet" },
  paused: { code: "paused", error: "Voucher sales are paused for a moment" },
  used: { code: "welcome_used", error: "You already had your Welcome voucher here" },
  welcome_first: { code: "welcome_first", error: "Your first one here is Welcome: +50%." },
  needs_visit: { code: "needs_visit", error: "One each visit: pay a bill here by card to buy it again" },
  not_vip: { code: "not_vip", error: "The VIP voucher is for guests with an invitation code." },
};

/** Why a voucher cannot be bought right now, or null when it can. */
export function buyRefusal(offer: VoucherOffer, voucher: MoneyVoucherKey, account: AccountRow | null): BuyRefusal | null {
  if (voucherPriceCents(voucher, offer.currency) === null) {
    return { ok: false, status: 409, code: "currency_mismatch", error: "Vouchers aren't sold in this place's currency" };
  }
  const acctCurrency = accountCurrency(account);
  if (offer.charges_enabled && acctCurrency && acctCurrency !== offer.currency) {
    return { ok: false, status: 409, code: "currency_mismatch", error: "This place's Stripe account does not settle in its currency" };
  }
  if (!offer.sell.includes(voucher)) {
    const reason = offer.unavailable[voucher] ?? "off";
    return { ok: false, status: 409, ...REFUSAL_FOR[reason] };
  }
  const min = MIN_CHARGE_CENTS[offer.currency] ?? 0;
  if (catalogLines(offer.currency)[voucher].price_cents < min) {
    return { ok: false, status: 409, code: "below_minimum", error: "This amount is below Stripe's minimum charge" };
  }
  return null;
}

/** The buying guest's Class, the follower count the refusal names, and when
 *  that count was last read (MESITA-4640, MESITA-4659). */
export type VipGuest = VipGuestRow | null;

/** MESITA-4659: VIP is checked when it is claimed. The follower count must have
 *  been read (a Sync, or the verification itself) within this long. */
export const VIP_CHECK_MAX_AGE_MS = 3_600_000;

/** When the guest's follower count was last read: the newer of the last Sync
 *  and the verification. Null when neither is known. */
export function vipCheckedAt(guest: VipGuest): number | null {
  const times = [guest?.synced_at, guest?.verified_at]
    .map((t) => (t ? Date.parse(t) : NaN))
    .filter((t) => Number.isFinite(t));
  return times.length ? Math.max(...times) : null;
}

/** VIP's guest gate (MESITA-4640; MESITA-3550 before it): the VIP class
 *  (consumers.guest_class, generated: an invitation code, MESITA-4849), and a
 *  follower count read within VIP_CHECK_MAX_AGE_MS of `now` (409 vip_recheck:
 *  the Offers page Syncs, then buys). Null when the guest may buy it; any other
 *  voucher passes. One each new visit is the offer's (PER_VISIT_VOUCHERS). The
 *  409 carries the caller's own followers so the ticket can say why.
 *
 *  MESITA-4662, the follower emulator: in test mode (!paymentsLivemode()) an
 *  emulated count is always fresh (no vip_recheck). It never makes a VIP. */
export function vipRefusal(
  voucher: MoneyVoucherKey,
  guest: VipGuest,
  now: Date,
  testMode: boolean,
): (BuyRefusal & { followers: number | null }) | null {
  if (voucher !== "voucher_vip") return null;
  const emulated = guest?.emulated ?? null;
  const emulating = emulated !== null && testMode;
  const followers = emulating ? emulated : guest?.followers ?? null;
  const isVip = guest?.guest_class === "vip";
  if (!isVip) {
    return {
      ok: false,
      status: 409,
      code: "not_vip",
      error: REFUSAL_FOR.not_vip.error,
      followers,
    };
  }
  if (emulating) return null;
  const checked = vipCheckedAt(guest);
  if (checked === null || now.getTime() - checked > VIP_CHECK_MAX_AGE_MS) {
    return {
      ok: false,
      status: 409,
      code: "vip_recheck",
      error: "Check your Instagram again to claim VIP.",
      followers,
    };
  }
  return null;
}

/** The buying guest's Class, for vipRefusal. A closed account reads null. */
export async function readVipGuest(admin: SupabaseClient, consumerId: string): Promise<VipGuest> {
  const res = await readVipStanding(admin, consumerId);
  if (!res.ok) throw new Error(`consumers: ${res.message}`);
  return res.row;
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
}): Record<string, string> {
  const units = [args.voucher, ...(args.followers ?? [])];
  const lines = catalogLines(args.currency);
  const meta: Record<string, string> = {
    mesita_kind: "wallet_voucher",
    purchase_id: args.purchaseId,
    place_id: args.placeId,
    consumer_id: args.consumerId,
    voucher: args.voucher,
    amount_cents: String(units.reduce((sum, k) => sum + lines[k].price_cents, 0)),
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
/** One unit: Welcome (once per guest per place), VIP (one each visit) and
 *  Big (MESITA-5134: MX$15,000 of credit each, against a MX$50,000 Credits
 *  Limit; "One Big per purchase"). */
export const BASKET_ONE_ONLY: ReadonlySet<MoneyVoucherKey> = new Set(["voucher_welcome", "voucher_vip", "voucher_5000"]);

/** Vouchers that existed and are not sold any more: STORIES ARE GONE (Pato,
 *  2026-11-22, MESITA-4641). Old purchases keep their key; a buy is refused
 *  with `voucher_retired` (409), never a bare bad_body. */
// MESITA-4698: Welcome and VIP are cashback lines now, not vouchers.
// MESITA-5124: Welcome is a voucher again; VIP and Story stay retired.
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
 *  keys, whole qty 1..5, Welcome, VIP and Big at most 1, no key twice. A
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
 *  buy does. Then VIP, then the sizes. */
const BASKET_ORDER: readonly MoneyVoucherKey[] = ["voucher_welcome", "voucher_vip", "voucher_200", "voucher_1000", "voucher_5000"];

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

/** "$100.00MX voucher" / "$10.00 voucher" for the open ones, in the
 *  place's currency (MESITA-3914); the earned ones by name. */
export function voucherName(k: MoneyVoucherKey, currency: string = MONEY_CURRENCY): string {
  switch (k) {
    case "voucher_200":
    case "voucher_1000":
    case "voucher_5000":
      return `${moneyText(catalogLines(currency)[k].price_cents, currency)} voucher`;
    case "voucher_welcome": return "Welcome voucher";
    case "voucher_vip": return "VIP voucher";
  }
}

export type PurchaseRow = { id: string; status: string; stripe_checkout_session_id: string | null };

/** Would this buy push the place past its Credits Limit (MESITA-3947)? Pure.
 *  `limitCents` is place_credit_limit: the place's own limit, else its
 *  currency's default (Admin › Payments › Credits Limit). It binds in both
 *  universes; it replaced the MX$20,000 test-mode cap of MESITA-3305. A
 *  null limit (no default for the currency) refuses: fail closed. A basket
 *  (MESITA-3841) counts every unit's credit, bonus included. */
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

/** The place's Credits Limit in cents, null when neither its own nor its
 *  currency's default exists. */
export async function readPlaceCreditLimit(admin: SupabaseClient, placeId: string): Promise<number | null> {
  const { data, error } = await admin.rpc("place_credit_limit", { p_place_id: placeId });
  if (error) throw new Error(`place_credit_limit: ${error.message}`);
  return data === null || data === undefined ? null : Number(data);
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
 *  has a row; the caller resumes it.
 *
 *  A basket (MESITA-3841): `followers` are the other voucher units, one row
 *  each, pointing to the lead (basket_lead_id, no request_id: a retry finds
 *  them by the lead). All or nothing.
 *
 *  MESITA-5134: the check and the rows are ONE database call,
 *  wallet_open_purchase, under a per-place advisory lock, and
 *  wallet_place_outstanding counts the credit of purchases still being paid
 *  (opening or open, last 30 minutes), so two buys at once can never both
 *  pass the limit. A quick read here first answers the common refusal
 *  without the lock. The bonus is the package's now, stored on the row, so a
 *  later change never moves a bought voucher. */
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
  },
): Promise<{ ok: true; duplicate: false; purchaseId: string } | { ok: true; duplicate: true } | BuyRefusal> {
  const followers = args.followers ?? [];
  const [outstanding, limit, rates] = await Promise.all([
    readPlaceOutstanding(admin, args.place.id, args.currency, args.livemode),
    readPlaceCreditLimit(admin, args.place.id),
    readCashbackRates(admin, args.place.id),
  ]);
  const bonus = voucherBonusFrom(rates);
  const lines = catalogLines(args.currency, bonus);
  // MESITA-5300: the basket as a whole does not fit the place's room.
  const capped = { ok: false as const, status: 409, code: "place_cap" as const, error: "Not that many left. Try fewer." };
  if (overCreditLimit(outstanding, [args.voucher, ...followers], limit, args.currency, bonus)) return capped;
  const row = (k: MoneyVoucherKey) => ({
    consumer_id: args.consumerId,
    place_id: args.place.id,
    amount_cents: lines[k].price_cents,
    currency: args.currency,
    livemode: args.livemode,
    stripe_account_id: args.account.stripe_account_id,
    voucher: k,
    bonus_cents: lines[k].bonus_cents,
    application_fee_cents: voucherFeeCents(k, args.currency),
    pay_source: args.paySource === "express" ? "express" : "card",
    pay_with: args.paySource === "express" ? "express" : null,
  });
  const { data, error } = await admin.rpc("wallet_open_purchase", {
    p_lead: { ...row(args.voucher), request_id: args.requestId, ...(args.origin ? { origin: args.origin } : {}) },
    p_followers: followers.map(row),
    p_limit_cents: limit,
  });
  if (error) throw new Error(`wallet_open_purchase: ${error.message}`);
  const res = (data ?? {}) as { ok?: boolean; code?: string; purchase_id?: string };
  if (res.ok && typeof res.purchase_id === "string") return { ok: true, duplicate: false, purchaseId: res.purchase_id };
  if (res.code === "duplicate") return { ok: true, duplicate: true };
  if (res.code === "place_cap") return capped;
  // Welcome's once-per-guest index on a follower (another tap bought it meanwhile).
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
    const [outstanding, limit] = await Promise.all([
      readPlaceOutstanding(admin, row.place_id, row.currency, row.livemode),
      readPlaceCreditLimit(admin, row.place_id),
    ]);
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
