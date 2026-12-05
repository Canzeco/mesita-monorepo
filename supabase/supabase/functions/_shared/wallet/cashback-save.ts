// THE PACKAGE's save (MESITA-5134, MESITA-5409), served by
// admin-cashback-defaults-save (moved out of its index.ts, MESITA-5448).
// The one writer of cashback_defaults.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import {
  CASHBACK_RATE_COLUMNS,
  hasVoucherPriceInput,
  packageUpsertRow,
  readCashbackDefaults,
  readCashbackInput,
  readPreviewOrderInput,
  readVoucherPriceConfig,
  readVoucherPriceInput,
  VOUCHER_PRICE_COLUMNS,
} from "./cashback.ts";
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

export async function saveCashbackDefaults(
  ctx: { admin: SupabaseClient; user: { id: string; email?: string | null } },
  body: Record<string, unknown>,
): Promise<Response> {
  let saved;
  let savedFee;
  let savedPrices;
  try {
    // MESITA-5586: the saved prices are read only for a save that sends one,
    // so a bonus, order or fee save never waits on (or fails with) them.
    [saved, savedFee, savedPrices] = await Promise.all([
      readCashbackDefaults(ctx.admin),
      readFeeTerms(ctx.admin),
      hasVoucherPriceInput(body) ? readVoucherPriceConfig(ctx.admin) : null,
    ]);
  } catch (err) {
    return internal("read", err);
  }
  const fee = readFeeInput(body, savedFee);
  if (!fee.ok) return json(fee, 400);
  const input = readCashbackInput(body, saved);
  if (!input.ok) return json({ ok: false, code: input.code, error: input.error }, 400);
  // MESITA-5158: the Prepay preview's order; absent keeps the saved one.
  const order = readPreviewOrderInput(body);
  if (!order.ok) return json({ ok: false, code: order.code, error: order.error }, 400);
  // MESITA-5586: the voucher prices; absent keeps the saved ones.
  const prices = savedPrices ? readVoucherPriceInput(body, savedPrices) : { ok: true as const, write: null };
  if (!prices.ok) return json({ ok: false, code: prices.code, error: prices.error }, 400);
  const by = ctx.user.email ?? ctx.user.id;
  const { data, error } = await ctx.admin
    .from("cashback_defaults")
    .upsert({
      ...packageUpsertRow(input.rates, order.order, by, new Date().toISOString()),
      voucher_fee_min_bps: fee.fee.min_bps,
      voucher_fee_max_bps: fee.fee.max_bps,
      voucher_fee_bps: fee.fee.fee_bps,
      ...(prices.write ?? {}),
    }, { onConflict: "id" })
    .select(`${CASHBACK_RATE_COLUMNS}, preview_order, voucher_fee_min_bps, voucher_fee_max_bps, voucher_fee_bps, ${VOUCHER_PRICE_COLUMNS}`)
    .single();
  if (error) {
    // A CHECK the validator missed still answers the owner's words.
    if (error.code === "23514" && error.message.includes("preview_order")) {
      return json({ ok: false, code: "invalid_preview_order", error: "The order must list Welcome, Medium, Small and Big once each." }, 400);
    }
    if (error.code === "23514" && error.message.includes("voucher_fee")) {
      return json({ ok: false, code: "out_of_range", field: "voucher_fee_bps", min: 0, max: 2000, error: "Current must be between min and max; max ≤ 20%" }, 400);
    }
    // MESITA-5586: the price CHECKs (voucher_base, price_mult range and
    // ladder, voucher_price_cap). Two saves that each pass the validator on
    // the row they read can still meet here: one raised the base, the other a
    // multiplier. The row's CHECK refuses the second.
    if (error.code === "23514" && ["voucher_base", "price_mult", "voucher_price_cap"].some((c) => error.message.includes(c))) {
      return json({ ok: false, code: "invalid_prices", error: "These prices break a rule: a price must be at most 999,999.99, the most Stripe charges. Reload and try again." }, 400);
    }
    if (error.code === "23514") {
      return json({ ok: false, code: "invalid_package", error: "These numbers break the package's ceilings or ladder." }, 400);
    }
    return internal("cashback_defaults", error.message);
  }
  console.log("[admin-cashback-defaults-save]", JSON.stringify({ ...input.rates, preview_order: order.order, fee: fee.fee, prices: prices.write, by }));
  return json({ ok: true, cashback_defaults: data });
}
