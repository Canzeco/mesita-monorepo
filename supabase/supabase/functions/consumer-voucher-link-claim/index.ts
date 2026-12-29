// Supabase Edge Function — consumer-voucher-link-claim
//
// MESITA-8110 (Quick Checkout): the signed-in person takes the credit behind a
// link. Any account works; the first one keeps it, once and for all. The bonus
// still counts its 3 hours from the payment.
//
// Stripe is read first, so a refund or a dispute Mesita has not heard of is
// applied before anybody can hold the credit.
//
// Body: { key }
// Response: { ok: true, outcome: "claimed" | "already_claimed" (by the caller),
//             kind: "credit" | "refund", purchase_id, place_id, voucher,
//             currency, price_cents, bonus_cents, bonus_at, bonus_landed,
//             test_mode }
//   kind refund: the place's Merchant account has ended, so the person gets
//   the money back through the normal refund steps, not credit.
//   400 bad_body (+field)   401 sign_in   403 test_guest   404 gone
//   409 claimed (by someone else) · not_paid · refunded · disputed · place_closed
//   410 account_deleted   429 daily_limit (+retry_at)
//   503 stripe_unavailable (safe to try again)
// A failure is { ok: false, code, error }, plus the fields named below; the
// page words its own text from `code`. Money is whole cents, times are ISO.
// A 500 is { ok: false, error } with no code.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, noStore, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { ensureConsumer } from "../_shared/consumers/ensure-consumer.ts";
import { quickDoor } from "../_shared/wallet/quick-start.ts";
import { claimLink } from "../_shared/wallet/quick-link.ts";

serveJson("consumer-voucher-link-claim", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to take this credit" });
  if (ctx instanceof Response) return ctx;
  // A first sign-in may have no guest row yet, and the credit needs one.
  const consumer = await ensureConsumer(ctx.admin, ctx.user);
  if (!consumer.ok) return json({ ok: false, ...(consumer.code ? { code: consumer.code } : {}), error: consumer.error }, consumer.status);

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return noStore(await claimLink(quickDoor(ctx), consumer.consumerId, bodyRes.body));
});
