// Supabase Edge Function — cron-place-creates-sync (internal)
//
// MESITA-5180: keeps paid place adds true to Stripe. pg_cron calls it every 5
// minutes (job `sync-place-creates`; kill switch:
// select cron.unschedule('sync-place-creates')). One pass, this Stripe mode
// only (C2):
//   1. open rows: Stripe paid → paid; Stripe expired, or no session after
//      10 minutes → expired (a complete-but-unpaid session stays open, M1);
//   2. paid rows: claim and create (a guest who never came back);
//   3. creating rows older than 5 minutes: re-claimed and created again,
//      the dead run counted (3 attempts, then a refund);
//   4. refund_pending rows: the refund again (no cap; `refund_failed` from
//      the 3rd failure);
//   5. created rows whose plan is owed (MESITA-5712): the premier_add_days
//      grant again (an error never refunds the place), or the refund of the
//      plan's part after a refused grant;
//   6. one `[place-create] hour` line: Checkouts started, paid, expired.
// Every move is _shared/places/place-create-payment.ts's.
//
// Body: { limit?: number }  (default 100, max 500)
// No Stripe key for this mode: { ok: true, skipped: "no_stripe_key" }.
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, readLimit, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { supabasePlaceCreateDb, supabasePlaceDeps } from "../_shared/places/place-create-store.ts";
import { sweepPlaceCreates } from "../_shared/places/place-create-payment.ts";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
/** Creates per pass: each is a Google Details call plus the door's model
 *  call, so a pass stays well inside the function's wall clock. */
const CREATES_PER_PASS = 20;

serveJson("cron-place-creates-sync", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const body = await readJsonOr<{ limit?: number }>(req, {});
  const limit = readLimit(body.limit, DEFAULT_LIMIT, MAX_LIMIT);
  const key = boostStripeKey();
  if (!key) return json({ ok: true, skipped: "no_stripe_key" });

  const counts = await sweepPlaceCreates(supabasePlaceCreateDb(admin), stripeClient(key), supabasePlaceDeps(admin), {
    livemode: boostLivemode(),
    nowMs: Date.now(),
    limit,
    createLimit: CREATES_PER_PASS,
  });
  return json({ ok: true, ...counts });
});
