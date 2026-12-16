// Supabase Edge Function — cron-partner-transfers-sync (internal)
//
// MESITA-5768, MESITA-7132: keeps what referral commissions are worth up to
// date. It sends no money: staff do, from Admin. pg_cron calls it every 5
// minutes (job `sync-partner-transfers`; kill switch:
// select cron.unschedule('sync-partner-transfers')). The name is from when
// commissions were Stripe transfers. One pass, this Stripe mode only:
//   1. a commission whose purchase is not final, whose money Stripe has not
//      dated, or whose charge is disputed is read again from its purchase and
//      from Stripe;
//   2. a purchase paid with a code in the last 30 days whose commission a
//      settle path missed gets its row (PARTNER_COMMISSION_PERCENT of what
//      Stripe charged).
// The work is _shared/partners/commission-sweep.ts's. Step 2 is behind
// genesis_partners (the answer says skipped: flag_off); step 1 runs either
// way. Each failure is logged; the next pass tries again.
//
// Body: { limit?: number }  (default 100, max 500)
// Response: { ok: true, recorded, stepped, failed, skipped?, stopped? }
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
