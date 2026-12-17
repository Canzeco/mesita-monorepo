// The buy door of a voucher (MESITA-3303): why a buy is refused, what its
// Stripe object carries, and the one `opening` row under the Credits Limit.
// Split from vouchers.ts (MESITA-7043); the offer is vouchers.ts's.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { MIN_CHARGE_CENTS, MONEY_CURRENCY, type VoucherBonusBps, currencyForCountry, voucherPriceCents } from "./money.ts";
import { voucherFeeCents } from "./fee.ts";
import { readCashbackRates, readVoucherPrices, voucherBonusFrom } from "./cashback.ts";
import type { MoneyCode } from "./money-codes.ts";
import { type MoneyVoucherKey, OFF_SALE_VOUCHERS, type VoucherReason } from "./money-state.ts";
import type { AccountRow } from "../business/payments.ts";
import type { VoucherPlace } from "./wallet.ts";
import { catalogLines, type VoucherCatalogLine, type VoucherOfferCore } from "./vouchers.ts";
import { basketItems, type BasketItem, type PurchaseOrigin } from "./voucher-basket.ts";
import { readPlaceCreditTerms, readPlaceOutstanding } from "./voucher-limit.ts";

/** The connected account's currency, from its country: Stripe's default
 *  currency is not stored, and a MX account settles in pesos. */
function accountCurrency(account: AccountRow | null): string | null {
  return currencyForCountry(account?.account_country);
}

// ── Buying ─────────────────────────────────────────────────────────────────

export type BuyRefusal = { ok: false; status: number; code: MoneyCode; error: string; url?: string; detail?: Record<string, unknown> };

export const REFUSAL_FOR: Record<VoucherReason, { code: MoneyCode; error: string }> = {
  off: { code: "not_available", error: "This place does not sell that voucher" },
  needs_account: { code: "no_account", error: "This place has not connected payments yet" },
  needs_loyalty_cards: { code: "not_available", error: "This place doesn't accept prepayments" },
  not_yet: { code: "not_yet", error: "This voucher is not on sale yet" },
  needs_card_payments: { code: "needs_card_payments", error: "This voucher needs card payments, which are not on yet" },
  needs_instagram: { code: "needs_instagram", error: "This voucher needs the Instagram connection, which is not on yet" },
  paused: { code: "paused", error: "Voucher sales are paused for a moment" },
  // The three Welcome reasons below are never given since MESITA-6212
  // (Welcome is off sale); kept because VoucherReason still names them.
  used: { code: "welcome_used", error: "You already had your Welcome voucher here" },
  requirements_missing: { code: "requirements_missing", error: "Welcome needs a verified phone number, an Instagram handle and a profile photo" },
};

/** Why a voucher cannot be bought right now, or null when it can. */
export function buyRefusal(offer: VoucherOfferCore, voucher: MoneyVoucherKey, account: AccountRow | null): BuyRefusal | null {
  // MESITA-6212: Welcome is not sold anywhere, whatever the place's switch.
  if (OFF_SALE_VOUCHERS.has(voucher)) return { ok: false, status: 409, ...REFUSAL_FOR.off };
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
  // MESITA-6212: an off-sale voucher (Welcome) never opens a row, whoever calls.
  if ([args.voucher, ...followers].some((k) => OFF_SALE_VOUCHERS.has(k))) return { ok: false, status: 409, ...REFUSAL_FOR.off };
  const [outstanding, terms, rates, prices] = await Promise.all([
    readPlaceOutstanding(admin, args.place.id, args.currency, args.livemode),
    readPlaceCreditTerms(admin, args.place.id, args.livemode),
    readCashbackRates(admin, args.place.id),
    // MESITA-5551: the stored prices; a failed read refuses the buy.
    readVoucherPrices(admin),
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
    },
    p_followers: followers.map(row),
    p_limit_cents: limit,
  });
  if (error) throw new Error(`wallet_open_purchase: ${error.message}`);
  const res = (data ?? {}) as { ok?: boolean; code?: string; purchase_id?: string; held_cents?: number; limit_cents?: number };
  if (res.ok && typeof res.purchase_id === "string") return { ok: true, duplicate: false, purchaseId: res.purchase_id };
  // MESITA-5848: an open twin names its lead; the guest's own request_id does not.
  if (res.code === "duplicate") return typeof res.purchase_id === "string" ? { ok: true, duplicate: true, twinId: res.purchase_id } : { ok: true, duplicate: true };
  if (res.code === "place_cap") return capped;
  // MESITA-7247: the guest's own limit here, 10 Big vouchers of credit.
  if (res.code === "guest_cap") {
    return {
      ok: false, status: 409, code: "guest_cap", error: "That's more credit than you can hold here. Spend some first.",
      detail: { held_cents: res.held_cents, limit_cents: res.limit_cents, currency: args.currency },
    };
  }
  // Welcome's once-per-guest index; unreachable since MESITA-6212 (no
  // Welcome row is opened), kept so an old answer still reads honestly.
  if (res.code === "welcome_used") return { ok: false, status: 409, ...REFUSAL_FOR.used };
  throw new Error(`wallet_open_purchase: ${res.code ?? "unknown"}`);
}
