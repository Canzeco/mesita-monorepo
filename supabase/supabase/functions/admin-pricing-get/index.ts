// Supabase Edge Function — admin-pricing-get
//
// admin-pricing-get — Admin › Pricing's read (MESITA-6354): every price on
// the platform as Pato sets it.
//
// Body: {} (ignored)
// Response: { ok: true,
//   currencies: [{ code: "mxn" | "usd" | "cad", country }],
//   vouchers: { prices: { mxn: { voucher_200, voucher_1000, voucher_5000 }, usd, cad },
//               bonus_bps: { voucher_200, voucher_1000, voucher_5000 } },
//   voucher_stamp, voucher_updated_at,
//   fee_bps: 500 (locked), bonus_wait_sec: 10800 (code),
//   platform: { place_create_cents, premier_pro_cents, premier_max_cents }
//     (each { default, [COUNTRY]: cents }, US$), platform_currency: "usd",
//   platform_stamp, platform_updated_at, platform_updated_by,
//   credit_line_sizes_usd_cents: [100000, 1000000],
//   limits: { bonus_max_bps, voucher_price_max_cents, voucher_price_min_cents: { mxn, usd, cad },
//             platform_price_min_cents, platform_price_max_cents },
//   add_funnel: { weeks: [{ week_start, steps: { add_started, tier_shown,
//     checkout_started, add_paid, place_added, add_abandoned },
//     added: { consumer, business } }] (8, this week first), capped } | null
//     (MESITA-6390: counted on this read from funnel_events; null when the
//     count failed),
//   stripe_prices: { [key]: { price_id, product_id, unit_amount_cents } | null } | null,
//   stripe_livemode (MESITA-6460: the Stripe Price each price charges in
//     STRIPE_MODE's universe; null when the read failed) }
//   500 { code: internal, request_id }
// Super-admins only. The body lives in _shared/pricing/pricing-admin.ts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { adminPricingGet } from "../_shared/pricing/pricing-admin.ts";

serveJson("admin-pricing-get", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  return await adminPricingGet(ctx.admin);
});
