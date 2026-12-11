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
// A save with no price key writes no price column and needs no price stamp.
//
// MESITA-6016: THE BONUSES AND THE FEE GET THE SAME GUARD. A save that
// carries one of the five rates must carry `expected_package_stamp`, and one
// that carries a fee number `expected_fee_stamp` (admin-voucher-prices-get's
// `package_stamp` and `fee_stamp`): absent, or not the stored section's,
// answers 409 `config_conflict` and writes nothing, so a tab opened before
// another admin's save can no longer undo it. Each stamp is made of its own
// section's numbers, so saving one section never makes another stale. EVERY
// save (an order-only save too) is now the UPDATE conditional on the
// `updated_at` of its one read; the upsert is left for a missing row.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import {
  CASHBACK_DEFAULTS,
  CASHBACK_RATE_COLUMNS,
  type CashbackRates,
  centsText,
  feeStamp,
  hasFeeInput,
  hasPackageInput,
  hasVoucherPriceInput,
  packageStamp,
  packageUpsertRow,
  readCashbackInput,
  readPreviewOrderInput,
  readVoucherPriceInput,
  readVoucherPriceState,
  VOUCHER_PRICE_COLUMNS,
  voucherPriceStamp,
} from "./cashback.ts";
import { MESITA_FEE_BPS_VOUCHER, VOUCHER_BASE_MAX_CENTS, VOUCHER_BASE_MIN_CENTS, VOUCHER_PRICE_MAX_CENTS, VOUCHER_PRICE_MULT_MAX, voucherPriceConfigFrom } from "./money.ts";
import { errorMessage } from "../core/errors.ts";
import { type FeeTerms, readFeeInput } from "../business/credit-lines.ts";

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

/** 409 with a section's own sentence (MESITA-6016): the bonuses or the fee
 *  are not the ones the page showed. */
function sectionConflict(what: string): Response {
  return json({ ok: false, code: "config_conflict", error: `${what} changed since this page loaded. Reload, then save.` }, 409);
}

/** The stored row's rates and fee with its own `updated_at`, in ONE read
 *  (MESITA-6016): what a save is judged against, and what its write is
 *  conditional on. No row yet answers the seed and a null `updatedAt` (only
 *  then may the save insert). A failed read THROWS: a save never judges a
 *  stamp against a fallback. */
async function readPackageState(admin: SupabaseClient): Promise<{ rates: CashbackRates; fee: FeeTerms; updatedAt: string | null }> {
  const { data, error } = await admin
    .from("cashback_defaults")
    .select(`${CASHBACK_RATE_COLUMNS}, voucher_fee_min_bps, voucher_fee_max_bps, voucher_fee_bps, updated_at`)
    .eq("id", true)
    .maybeSingle();
  if (error) throw new Error(`cashback_defaults: ${error.message}`);
  if (!data) {
    return { rates: { ...CASHBACK_DEFAULTS }, fee: { min_bps: MESITA_FEE_BPS_VOUCHER, max_bps: MESITA_FEE_BPS_VOUCHER, fee_bps: MESITA_FEE_BPS_VOUCHER }, updatedAt: null };
  }
  const d = data as unknown as CashbackRates & { voucher_fee_min_bps: number; voucher_fee_max_bps: number; voucher_fee_bps: number; updated_at?: unknown };
  return {
    rates: { returning_bps: d.returning_bps, welcome_bonus_bps: d.welcome_bonus_bps, small_bonus_bps: d.small_bonus_bps, medium_bonus_bps: d.medium_bonus_bps, big_bonus_bps: d.big_bonus_bps },
    fee: { min_bps: d.voucher_fee_min_bps, max_bps: d.voucher_fee_max_bps, fee_bps: d.voucher_fee_bps },
    updatedAt: typeof d.updated_at === "string" && d.updated_at ? d.updated_at : null,
  };
}

/** The keys this door no longer takes (MESITA-6354). */
const MOVED_TO_PRICING = [
  "voucher_fee_min_bps", "voucher_fee_max_bps", "voucher_fee_bps",
  "small_bonus_bps", "medium_bonus_bps", "big_bonus_bps",
  "voucher_base_cents", "welcome_price_mult", "small_price_mult", "medium_price_mult", "big_price_mult", "voucher_prices_cents",
] as const;

/** A stamp the save must carry: a non-empty string. */
const isStamp = (v: unknown): v is string => typeof v === "string" && v !== "";

export async function saveCashbackDefaults(
  ctx: { admin: SupabaseClient; user: { id: string; email?: string | null } },
  body: Record<string, unknown>,
): Promise<Response> {
  // MESITA-6354: the voucher prices, the three voucher bonuses and the fee
  // left this door. The prices and bonuses are set on Admin › Pricing
  // (admin-pricing-save); the fee is locked in code (0% on vouchers and
  // bills, 10% on bids, MESITA-6459), and nobody edits it here.
  const moved = MOVED_TO_PRICING.find((k) => body[k] !== undefined && body[k] !== null);
  if (moved) {
    return json({
      ok: false,
      code: moved.startsWith("voucher_fee") ? "fee_locked" : "moved_to_pricing",
      field: moved,
      error: moved.startsWith("voucher_fee")
        ? "Mesita's fee is set in code (0% on vouchers and bills, 10% on bids) and cannot be changed here."
        : "Voucher prices and bonuses are set on Admin › Pricing.",
    }, 400);
  }
  // MESITA-5634, MESITA-6016: a save says which prices, bonuses and fee its
  // page showed, for each section it carries, before anything is read.
  const savesPrices = hasVoucherPriceInput(body);
  const savesPackage = hasPackageInput(body);
  const savesFee = hasFeeInput(body);
  const expectedStamp = body.expected_price_stamp;
  if (savesPrices && !isStamp(expectedStamp)) {
    return priceConflict("expected_price_stamp is required: reload, then save.");
  }
  if (savesPackage && !isStamp(body.expected_package_stamp)) {
    return json({ ok: false, code: "config_conflict", error: "expected_package_stamp is required: reload, then save." }, 409);
  }
  if (savesFee && !isStamp(body.expected_fee_stamp)) {
    return json({ ok: false, code: "config_conflict", error: "expected_fee_stamp is required: reload, then save." }, 409);
  }
  let state;
  let priceState;
  try {
    // MESITA-5586: the saved prices are read only for a save that sends one,
    // so a bonus, order or fee save never waits on (or fails with) them.
    // MESITA-6016: the rates and the fee come from the row's one read, with
    // the `updated_at` every write below is conditional on.
    [state, priceState] = await Promise.all([
      readPackageState(ctx.admin),
      savesPrices ? readVoucherPriceState(ctx.admin) : null,
    ]);
  } catch (err) {
    return internal("read", err);
  }
  const saved = state.rates;
  const savedFee = state.fee;
  if (priceState && expectedStamp !== voucherPriceStamp(priceState.config)) return priceConflict();
  // The two reads are of one row: a save that landed between them is a
  // conflict, never a mix of two rows.
  if (priceState && priceState.updatedAt !== state.updatedAt) return priceConflict();
  if (savesPackage && body.expected_package_stamp !== packageStamp(saved)) return sectionConflict("The bonuses");
  if (savesFee && body.expected_fee_stamp !== feeStamp(savedFee)) return sectionConflict("Mesita's fee");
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
  if (state.updatedAt) {
    // The stored row, only if it is still the one read (MESITA-5634; every
    // save since MESITA-6016): a save that landed in between leaves no row to
    // update, so what is written is exactly what was judged.
    const { id: _id, ...patch } = row as Record<string, unknown>;
    ({ data, error } = await ctx.admin
      .from("cashback_defaults")
      .update({ ...patch, ...(prices.write ?? {}) })
      .eq("id", true)
      .eq("updated_at", state.updatedAt)
      .select(columns)
      .maybeSingle());
    if (!error && !data) return savesPrices ? priceConflict() : sectionConflict("The package");
  } else {
    // No row yet: the insert carries the whole judged configuration, never
    // the column defaults under one sent key.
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
  // MESITA-6016: the bonuses' and the fee's stamps too, for the next save of each.
  const d = (data ?? {}) as Record<string, number>;
  return json({
    ok: true,
    cashback_defaults: data,
    price_stamp: voucherPriceStamp(voucherPriceConfigFrom(data)),
    package_stamp: packageStamp(d),
    fee_stamp: feeStamp({ min_bps: d.voucher_fee_min_bps, max_bps: d.voucher_fee_max_bps, fee_bps: d.voucher_fee_bps }),
  });
}

/** The voucher half of Admin › Pricing (MESITA-6354) writes through here, so
 *  `cashback_defaults` keeps one writer module. `expectedUpdatedAt` null means
 *  no row yet: the patch is inserted. Answers the stored `updated_at`, or no
 *  row when the stamp no longer matches. */
export function writeVoucherPricingRow(
  admin: SupabaseClient,
  patch: Record<string, unknown>,
  expectedUpdatedAt: string | null,
) {
  const q = expectedUpdatedAt
    ? admin.from("cashback_defaults").update(patch).eq("id", true).eq("updated_at", expectedUpdatedAt)
    : admin.from("cashback_defaults").upsert({ id: true, ...patch }, { onConflict: "id" });
  return q.select("updated_at").maybeSingle();
}
