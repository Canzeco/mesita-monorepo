// Supabase Edge Function — admin-pricing-save
//
// admin-pricing-save — Admin › Pricing's one save (MESITA-6354, Pato,
// 2026-12-08): the voucher prices and bonuses, and the prices to add a place
// and for Premier Pro and Max per country. The fee is not here: it is set in
// code (0% on vouchers and bills, 10% on bids, MESITA-6459), locked, and a body naming it is refused with 400 fee_locked.
//
// Body: { vouchers?: { prices?: { mxn?: { voucher_200?, voucher_1000?, voucher_5000? }, usd?, cad? },
//                      bonus_bps?: { voucher_200?, voucher_1000?, voucher_5000? } },
//         expected_voucher_stamp? (required with vouchers),
//         place_create_cents?, premier_pro_cents?, premier_max_cents?
//           (each a whole map { default, [COUNTRY]: cents } in US$; it replaces the stored one),
//         expected_platform_stamp? (required with any of the three) }
// The voucher part is merged over the stored prices and bonuses and judged
// whole: each price from Stripe's minimum charge to its cap, Small ≤ Medium
// ≤ Big per currency, each bonus 0–50 %, Small ≤ Medium ≤ Big. A country is
// a two-letter code; every price US$0.50 to US$999,999.99.
// MESITA-6460: each saved platform price is first made a Stripe Price on
// Mesita's own account, in STRIPE_MODE's universe (test unless Pato set
// live): Products "Mesita Standard", "Mesita Premier Pro", "Mesita Premier
// Max" by fixed id, Prices by lookup_key (an active Price at the same amount
// is reused). Its id is stored in platform_stripe_prices; the add-a-place
// Checkout charges it.
// Response: { ok: true, vouchers?, voucher_stamp?, platform?, platform_stamp?,
//             stripe_prices?: { [key]: { price_id, product_id, unit_amount_cents } }, stripe_livemode? }
//   400 { code: invalid_prices, field?, error } (the sentence names the rule)
//   503 { code: not_configured, env_var, error } (no Stripe key: nothing written)
//   502 { code: stripe_unavailable, error } (Stripe refused the Price: nothing written)
//   400 { code: fee_locked | nothing_to_save, error }
//   409 { code: config_conflict, error } (no stamp, a stale stamp, or a save landed in between)
//   500 { code: internal, request_id }
// A new price is the price at the next read; a purchase already opened keeps
// its own. Every save keeps the old row: cashback_defaults_history and
// platform_prices_history. Super-admins only.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { readJson, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { adminPricingSave } from "../_shared/pricing/pricing-admin.ts";

serveJson("admin-pricing-save", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return await adminPricingSave({ admin: ctx.admin, user: ctx.user }, bodyRes.body);
});
