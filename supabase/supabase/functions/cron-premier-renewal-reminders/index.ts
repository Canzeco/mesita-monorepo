// Supabase Edge Function — cron-premier-renewal-reminders (internal)
//
// MESITA-6471 (pricing plan step 9): seven days before a Premier year renews,
// whoever controls its renewal (the payer before a claim, the owner after)
// gets one Me › Notifications row and one push with the date and the price.
// pg_cron calls it once a day (job `remind-premier-renewals`, 16:00 UTC). The
// rules are _shared/premier/renewal-reminder.ts; premier_renewal_remind
// writes the reminder row before the push, so a rerun sends nothing.
//
// Behind the `premier_subscriptions` flag: off, it answers skipped and reads
// nothing. No Premier Stripe key: skipped too.
//
// A run with a failed row answers 500, so the cron log shows it; nothing was
// written for that row, and the next run tries it again.
//
// Kill switch: select cron.unschedule('remind-premier-renewals');
//
// Body: { limit?: number }  (default 200, max 500)
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, readLimit, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { boostLivemode, boostStripeKey, stripeClient } from "../_shared/integrations/stripe/stripe.ts";
import { premierPackForCharge } from "../_shared/pricing/platform-prices.ts";
import { refillSeats } from "../_shared/premier/refill-checkout.ts";
import { reminderStore, runRenewalReminders } from "../_shared/premier/renewal-reminder.ts";

const DEFAULT_LIMIT = 200;
const MAX_LIMIT = 500;

serveJson("cron-premier-renewal-reminders", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const body = await readJsonOr<{ limit?: number }>(req, {});
  const limit = readLimit(body.limit, DEFAULT_LIMIT, MAX_LIMIT);
  const key = boostStripeKey();
  const report = await runRenewalReminders({
    ...reminderStore(admin),
    flagOn: () => flagOn(admin, "premier_subscriptions"),
    stripe: key ? stripeClient(key) : null,
    livemode: boostLivemode(),
    now: () => Date.now(),
    seats: (placeId) => refillSeats(admin, placeId),
    prices: () => premierPackForCharge(admin),
  }, limit);
  console.log("[cron-premier-renewal-reminders]", JSON.stringify(report));
  if (!report.ok) return json({ ...report, code: "remind_failed" }, 500);
  return json(report);
});
