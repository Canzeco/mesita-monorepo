// Supabase Edge Function — consumer-voucher-quick-start
//
// MESITA-8110 (Quick Checkout): a visitor with no account taps one voucher on
// a place's buy page and pays on Stripe's own page, on the place's connected
// account, by card. The rules are in _shared/wallet/quick-start.ts.
//
// Any caller: the publishable key, no session read. Off until the flag
// quick_checkout is on and the place is switched on (_shared/core/web-places.ts),
// and never open while the email sender is not configured.
//
// Body: { place_id: uuid, voucher: "voucher_200" | "voucher_1000",
//         expected: { price_cents, credit_cents }  what the visitor saw,
//         request_id: uuid       new for each tap, the same to retry one tap,
//         browser_key: string    43 characters (32 random bytes, base64url)
//                                the page makes once and keeps,
//         language: "es" | "en",
//         source?: "google" | "instagram" | "qr"  anything else is dropped,
//         return_url: string     the page the visitor is on; Back goes there }
// Response: { ok: true, url, session_id, expires_at, voucher, currency,
//             price_cents, bonus_cents, credit_cents, test_mode }
//   After paying, Stripe goes to <return_url's origin>/v/ready?session_id=...
//   400 bad_body (+field) · address_unknown
//   404 not_available · gone
//   409 price_changed (+lines) · no_account · currency_mismatch · paused ·
//       below_minimum · needs_card_payments · not_yet · place_cap ·
//       quick_busy · request_used · already_paid (+session_id) · expired
//   429 slow_down (+retry_at) · address_busy
//   502 checkout_failed   503 email_not_ready · not_configured · stripe_unavailable
// A failure is { ok: false, code, error }, plus the fields named below; the
// page words its own text from `code`. Money is whole cents, times are ISO.
// A 500 is { ok: false, error } with no code.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { noStore, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { callerAddress, limitHashKey, limitSubjectHash } from "../_shared/core/limits.ts";
import { quickDoor, startQuick } from "../_shared/wallet/quick-start.ts";

serveJson("consumer-voucher-quick-start", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return noStore(await startQuick(
    quickDoor(ctx),
    bodyRes.body,
    callerAddress(req),
    (address) => limitSubjectHash(limitHashKey(), `quick:${address}`),
  ));
});
