// THE PACKAGE's save (MESITA-5134, MESITA-5409), served by
// admin-cashback-defaults-save (moved out of its index.ts, MESITA-5448).
// The one writer of cashback_defaults.
//
// MESITA-5634: A PRICE SAVE IS JUDGED AGAINST THE STORED PRICES AND NEVER
// LANDS OVER A NEWER SAVE. A save that carries a price key
//   1. must carry `expected_price_stamp`, the `price_stamp` its page read
//      (admin-voucher-prices-get): absent, or not the stored prices' stamp,
//      answers 409 `config_conflict` and writes nothing;
//   2. is merged over the stored prices and judged whole (the ranges, the
//      ladder, Stripe's cap and Stripe's minimum charge), each broken rule in
//      its own sentence;
//   3. is written as an UPDATE of the stored row, conditional on the
//      `updated_at` read with the prices in step 1's one read. Postgres then
//      judges the CHECKs on the stored row with the sent columns laid over
//      it (the upsert it replaces judged them on the column defaults, so a
//      valid save of one key against non-default prices answered 23514), and
//      a save that landed in between leaves no row to update: 409, nothing
//      written. So the configuration stored is exactly the one judged.
// A save with no price key is the upsert it always was: it writes no price
// column and needs no stamp.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import {
  CASHBACK_RATE_COLUMNS,
  centsText,
  hasVoucherPriceInput,
  packageUpsertRow,
  readCashbackDefaults,
  readCashbackInput,
  readPreviewOrderInput,
  readVoucherPriceInput,
  readVoucherPriceState,
  VOUCHER_PRICE_COLUMNS,
  voucherPriceStamp,
} from "./cashback.ts";
import { VOUCHER_BASE_MAX_CENTS, VOUCHER_BASE_MIN_CENTS, VOUCHER_PRICE_MAX_CENTS, VOUCHER_PRICE_MULT_MAX, voucherPriceConfigFrom } from "./money.ts";
import { errorMessage } from "../core/errors.ts";
import { readFeeInput, readFeeTerms } from "../business/credit-lines.ts";

function internal(where: string, err: unknown): Response {
  const requestId = crypto.randomUUID();
  console.error("[admin-cashback-defaults-save] internal", JSON.stringify({ request_id: requestId, where, error: errorMessage(err) }));
  return json({
    ok: false,
    code: "internal",
    request_id: requestId,
    error: `Something went wrong. Try again; if it repeats, send Mesita this code: ${requestId}.`,
  }, 500);
}

/** 409: the prices are not the ones the page showed (the flags section's
 *  code, MESITA-5569, so the console reads it the same way). */
function priceConflict(error = "The voucher prices changed since this page loaded. Reload, then save."): Response {
  return json({ ok: false, code: "config_conflict", error }, 409);
}

/** Each price CHECK on cashback_defaults and its own sentence (MESITA-5634):
 *  the validator names the voucher and the currency before the write; this
 *  is the row's last word, which only knows which rule broke. */
const PRICE_CHECK_SENTENCES: readonly (readonly [string, string])[] = [
  ["cashback_defaults_voucher_base_check", `Each base price must be a whole number of cents between ${centsText(VOUCHER_BASE_MIN_CENTS)} and ${centsText(VOUCHER_BASE_MAX_CENTS)}, one for each selling currency.`],
  ["cashback_defaults_price_mult_range_check", `Each multiplier must be a whole number between 1 and ${VOUCHER_PRICE_MULT_MAX}.`],
  ["cashback_defaults_price_mult_ladder_check", "Small's multiplier must be at most Medium's, and Medium's at most Big's."],
  ["cashback_defaults_voucher_price_cap_check", `A price must be at most ${centsText(VOUCHER_PRICE_MAX_CENTS)}, the most Stripe charges.`],
];

export async function saveCashbackDefaults(
  ctx: { admin: SupabaseClient; user: { id: string; email?: string | null } },
  body: Record<string, unknown>,
): Promise<Response> {
  // MESITA-5634: a price save says which prices its page showed, before
  // anything is read.
  const savesPrices = hasVoucherPriceInput(body);
  const expectedStamp = body.expected_price_stamp;
  if (savesPrices && (typeof expectedStamp !== "string" || expectedStamp === "")) {
    return priceConflict("expected_price_stamp is required: reload, then save.");
  }
  let saved;
  let savedFee;
  let priceState;
  try {
    // MESITA-5586: the saved prices are read only for a save that sends one,
    // so a bonus, order or fee save never waits on (or fails with) them.
    [saved, savedFee, priceState] = await Promise.all([
      readCashbackDefaults(ctx.admin),
      readFeeTerms(ctx.admin),
      savesPrices ? readVoucherPriceState(ctx.admin) : null,
    ]);
  } catch (err) {
    return internal("read", err);
  }
  if (priceState && expectedStamp !== voucherPriceStamp(priceState.config)) return priceConflict();
  const fee = readFeeInput(body, savedFee);
  if (!fee.ok) return json(fee, 400);
  const input = readCashbackInput(body, saved);
  if (!input.ok) return json({ ok: false, code: input.code, error: input.error }, 400);
  // MESITA-5158: the Prepay preview's order; absent keeps the saved one.
  const order = readPreviewOrderInput(body);
  if (!order.ok) return json({ ok: false, code: order.code, error: order.error }, 400);
  // MESITA-5586: the voucher prices; absent keeps the saved ones.
  const prices = priceState ? readVoucherPriceInput(body, priceState.config) : { ok: true as const, write: null, merged: null };
  if (!prices.ok) return json({ ok: false, code: prices.code, error: prices.error }, 400);
  const by = ctx.user.email ?? ctx.user.id;
  const row = {
    ...packageUpsertRow(input.rates, order.order, by, new Date().toISOString()),
    voucher_fee_min_bps: fee.fee.min_bps,
    voucher_fee_max_bps: fee.fee.max_bps,
    voucher_fee_bps: fee.fee.fee_bps,
  };
  const columns = `${CASHBACK_RATE_COLUMNS}, preview_order, voucher_fee_min_bps, voucher_fee_max_bps, voucher_fee_bps, ${VOUCHER_PRICE_COLUMNS}`;
  let data: Record<string, unknown> | null;
  let error: { code?: string; message: string } | null;
  if (priceState?.updatedAt) {
    // The stored row, only if it is still the one read (MESITA-5634).
    const { id: _id, ...patch } = row as Record<string, unknown>;
    ({ data, error } = await ctx.admin
      .from("cashback_defaults")
      .update({ ...patch, ...(prices.write ?? {}) })
      .eq("id", true)
      .eq("updated_at", priceState.updatedAt)
      .select(columns)
      .maybeSingle());
    if (!error && !data) return priceConflict();
  } else {
    // No price sent; or no row yet, and then the insert carries the whole
    // judged configuration, never the column defaults under one sent key.
    ({ data, error } = await ctx.admin
      .from("cashback_defaults")
      .upsert({ ...row, ...(prices.merged ?? {}) }, { onConflict: "id" })
      .select(columns)
      .single());
  }
  if (error) {
    // A CHECK the validator missed still answers the owner's words.
    if (error.code === "23514" && error.message.includes("preview_order")) {
      return json({ ok: false, code: "invalid_preview_order", error: "The order must list Welcome, Medium, Small and Big once each." }, 400);
    }
    if (error.code === "23514" && error.message.includes("voucher_fee")) {
      return json({ ok: false, code: "out_of_range", field: "voucher_fee_bps", min: 0, max: 2000, error: "Current must be between min and max; max ≤ 20%" }, 400);
    }
    // MESITA-5586, MESITA-5634: the four price CHECKs, each in its own words.
    const priceCheck = error.code === "23514" ? PRICE_CHECK_SENTENCES.find(([name]) => error.message.includes(name)) : undefined;
    if (priceCheck) {
      return json({ ok: false, code: "invalid_prices", error: `These prices break a rule: ${priceCheck[1]} Reload and try again.` }, 400);
    }
    if (error.code === "23514") {
      return json({ ok: false, code: "invalid_package", error: "These numbers break the package's ceilings or ladder." }, 400);
    }
    return internal("cashback_defaults", error.message);
  }
  console.log("[admin-cashback-defaults-save]", JSON.stringify({ ...input.rates, preview_order: order.order, fee: fee.fee, prices: prices.write, by }));
  // The stamp of the prices as they are stored now: the next save's
  // `expected_price_stamp`.
  return json({ ok: true, cashback_defaults: data, price_stamp: voucherPriceStamp(voucherPriceConfigFrom(data)) });
}
