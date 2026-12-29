// Supabase Edge Function — consumer-voucher-link-get
//
// MESITA-8110 (Quick Checkout): the page behind mesita.ai/v/<key>. It only
// looks: opening a link takes nothing. It never says who paid.
//
// Any caller with the key.
//
// Body: { key }
// Response: { ok: true, state: ready | taken | refunded | disputed | checking,
//             kind: "credit" | "refund",
//             place: { id, slug, name, photo } | null, voucher, currency,
//             price_cents, bonus_cents, bonus_at, test_mode }
//   400 bad_body (+field)
//   404 gone (unknown, replaced by a newer link, or not paid)
// A failure is { ok: false, code, error }, plus the fields named below; the
// page words its own text from `code`. Money is whole cents, times are ISO.
// A 500 is { ok: false, error } with no code.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { noStore, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { quickDoor } from "../_shared/wallet/quick-start.ts";
import { readLink } from "../_shared/wallet/quick-link.ts";

serveJson("consumer-voucher-link-get", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return noStore(await readLink(quickDoor(ctx), bodyRes.body));
});
