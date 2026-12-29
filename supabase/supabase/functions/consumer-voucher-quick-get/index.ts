// Supabase Edge Function — consumer-voucher-quick-get
//
// MESITA-8110 (Quick Checkout): the page Stripe returns to. It answers how the
// purchase stands and, once it is paid, the link that takes the credit. An
// unpaid purchase is read from Stripe live, so nobody waits for its event.
//
// Any caller with BOTH secrets: the Checkout session's id and the browser_key
// that started it. Either one wrong is the same 404.
//
// Body: { session_id: "cs_...", browser_key }
// Response: { ok: true, state, kind: "credit" | "refund",
//             place: { id, slug, name, photo } | null, voucher, currency,
//             price_cents, bonus_cents, bonus_at, email_status, test_mode,
//             key?, link?, email?, email_changes_left? }
//   state: waiting (not seen as paid yet: ask again) | ready | taken |
//          expired (not paid) | refunded | disputed | checking
//   The amounts are what is left after a partial refund. bonus_at is null
//   until it is paid. kind is refund when the place's Merchant account has
//   ended: whoever takes it gets money back, not credit.
//   key, link, email (masked) and email_changes_left come only with ready. A
//   null key and link: offer consumer-voucher-quick-email-set for a new link.
//   400 bad_body (+field)   404 gone
// A failure is { ok: false, code, error }, plus the fields named below; the
// page words its own text from `code`. Money is whole cents, times are ISO.
// A 500 is { ok: false, error } with no code.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { noStore, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { quickDoor } from "../_shared/wallet/quick-start.ts";
import { readQuick } from "../_shared/wallet/quick-link.ts";

serveJson("consumer-voucher-quick-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return noStore(await readQuick(quickDoor(ctx), bodyRes.body));
});
