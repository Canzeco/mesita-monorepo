// Supabase Edge Function — cron-bid-fee-charge (internal)
//
// MESITA-6648: once a day (job `charge-bid-fees`, 15:00 UTC = 09:00 Mexico
// City) every place with bid rows from before this month that no charge has
// stated, or with an unpaid charge, gets its statement and one charge on
// Mesita's own Stripe account against the card it keeps with Mesita
// (_shared/wallet/bid-fee.ts). A decline or no card pauses the place's bids
// until a charge succeeds. In practice it cuts on the 1st and retries daily.
//
// Behind the `bid_fee_charge` flag: off, it answers ok and does nothing.
// A run with errors answers 500, so the cron log shows it.
//
// Kill switch: select cron.unschedule('charge-bid-fees');
//
// Body: {}
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { runBidFeeCharges } from "../_shared/wallet/bid-fee.ts";
import { paymentsLivemode, paymentsStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";

serveJson("cron-bid-fee-charge", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;

  if (!(await flagOn(ctx.admin, "bid_fee_charge"))) return json({ ok: true, off: true });
  const key = paymentsStripeKey();
  if (!key) return json({ ok: false, code: "stripe_off" }, 503);

  const report = await runBidFeeCharges({
    admin: ctx.admin,
    stripe: stripeClient(key),
    livemode: paymentsLivemode(),
    now: () => new Date(),
  });
  console.log("[cron-bid-fee-charge]", JSON.stringify(report));
  if (report.errors.length > 0) return json({ ok: false, code: "charge_failed", ...report }, 500);
  return json({ ok: true, ...report });
});
