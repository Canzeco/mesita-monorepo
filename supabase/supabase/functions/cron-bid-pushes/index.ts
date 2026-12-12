// Supabase Edge Function — cron-bid-pushes (internal)
//
// MESITA-6545: a place's team gets three pushes per bid (at the start, at
// halfway down, in the last 5 minutes). pg_cron calls it every minute (job
// `push-bids`), and only while the `bids` flag is on and a bid is live: the
// job's own command checks both before it makes the request. One tick sends
// every push owed now (_shared/wallet/bid-team-push.ts runBidPushes): the
// claim in SQL makes each push go out once per bid, place and stage.
//
// It moves no money and asks Stripe nothing. With the `bids` flag off it
// answers 200 with due 0 and reads nothing else.
//
// Answers 500 (code push_failed) only for a database or claim failure, so the
// cron log shows it; Expo missing a push is logged and answered 200, and the
// next tick retries it. Each tick logs { due, sent, errors, guest }.
//
// MESITA-6767: the same tick then pushes the guest how their bid ended
// (card declined, expired), for the bid_ended rows of the last 10 minutes
// still unsent (_shared/wallet/bid-guest-push.ts runBidGuestPushes). The
// job's gate also opens while such a row is waiting, so an expiry after the
// last live bid still goes out.
//
// Kill switches: 1. the admin console's notification switches bid_team and
// bid_guest; 2. a
// forward migration with select cron.unschedule('push-bids').
//
// Body: {}
// Auth: verify_jwt = true + requireInternalRequest (the pg_cron vault key).

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireInternalRequest } from "../_shared/core/request.ts";
import { runBidPushes } from "../_shared/wallet/bid-team-push.ts";
import { runBidGuestPushes } from "../_shared/wallet/bid-guest-push.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";

serveJson("cron-bid-pushes", async (req) => {
  const ctx = requireInternalRequest(req);
  if (ctx instanceof Response) return ctx;

  const livemode = paymentsLivemode();
  const team = await runBidPushes(ctx.admin, { livemode });
  const guest = await runBidGuestPushes(ctx.admin, { livemode });
  const report = { ...team, guest, errors: [...team.errors, ...guest.errors] };
  console.log("[cron-bid-pushes]", JSON.stringify(report));
  if (report.errors.length > 0) return json({ ok: false, code: "push_failed", ...report }, 500);
  return json({ ok: true, ...report });
});
