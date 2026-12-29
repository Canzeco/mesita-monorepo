// Supabase Edge Function — consumer-voucher-quick-email-set
//
// MESITA-8110 (Quick Checkout): the browser that paid sends the link to
// another address, or again to the same one. The link changes: the one already
// sent stops working, and the page must keep the new key. Three changes.
//
// Any caller with both secrets, as consumer-voucher-quick-get.
//
// Body: { session_id: "cs_...", browser_key, email }
// Response: { ok: true, key, link, email (masked), email_status: "pending",
//             email_changes_left }
//   400 bad_body (+field) · email   404 gone
//   409 not_ready · claimed · refunded · disputed
//   429 too_many_changes   503 email_not_ready
// A failure is { ok: false, code, error }, plus the fields named below; the
// page words its own text from `code`. Money is whole cents, times are ISO.
// A 500 is { ok: false, error } with no code.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { noStore, readJson, serveJson } from "../_shared/core/http.ts";
import { openRequest } from "../_shared/core/request.ts";
import { quickDoor } from "../_shared/wallet/quick-start.ts";
import { setQuickEmail } from "../_shared/wallet/quick-link.ts";

serveJson("consumer-voucher-quick-email-set", async (req) => {
  const ctx = openRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  return noStore(await setQuickEmail(quickDoor(ctx), bodyRes.body));
});
