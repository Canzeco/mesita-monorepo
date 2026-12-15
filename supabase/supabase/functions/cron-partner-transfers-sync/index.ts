// Supabase Edge Function — cron-partner-transfers-sync (internal)
//
// MESITA-5768: partner commissions reach the partner. pg_cron calls it every
// 5 minutes (job `sync-partner-transfers`; kill switch:
// select cron.unschedule('sync-partner-transfers')). One pass, this Stripe
// mode only:
//   1. a purchase paid with a partner code in the last 30 days whose
//      commission a settle path missed gets its row (what Stripe charged,
//      PARTNER_COMMISSION_PERCENT of it);
//   2. every pending commission is stepped against its purchase as it stands
//      now: the transfer to the partner's account when the purchase is final
//      and the partner can receive it, void when the purchase was refunded,
//      else it waits. Each failure is logged; the next pass retries;
//   3. a take-back left unsettled (a refund or a dispute whose reversal
//      failed or found the row busy) is finished: reversed on Stripe, or
//      owed back.
// Every move is _shared/partners/commission.ts's. Steps 1 and 2 are behind
// genesis_partners: off, nothing is recorded and no transfer is made (the
// answer says skipped: flag_off). Step 3 runs either way (MESITA-5935).
//
// Body: { limit?: number }  (default 100, max 500)
// No Stripe key for this mode: { ok: true, skipped: "no_stripe_key" }.
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { syncPartnerCommissions } from "../_shared/partners/commission-sweep.ts";

const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

serveJson("cron-partner-transfers-sync", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const body = await readJsonOr<{ limit?: number }>(req, {});
  const limit = Math.min(Math.max(Number(body.limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const key = boostStripeKey();
  if (!key) return json({ ok: true, skipped: "no_stripe_key" });

  const counts = await syncPartnerCommissions(admin, stripeClient(key), { livemode: boostLivemode(), limit });
  return json({ ok: true, ...counts });
});
