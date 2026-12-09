// Supabase Edge Function — consumer-premier-subscriptions-list
//
// MESITA-6473 (pricing plan step 11): Me › Plan's Premier box, the Premier
// subscriptions the guest pays (active, past_due, and an owner's scheduled
// take-over): tier, place, renewal date, whether it renews, and
// managed_by_owner once someone else holds the place's live owner seat
// (_shared/premier/subscription-manage.ts listPayerSubscriptions). Only the
// caller's own rows. With premier_subscriptions off: enabled false and no
// rows, so the screen is the one from before.
//
// Body: {}
// Response: { ok: true, enabled: boolean,
//             subscriptions: [{ id, place_id, place_name, tier: 1|2,
//               status: "active"|"past_due"|"scheduled", renews, period_end,
//               managed_by_owner, can_toggle }] }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { flagOn } from "../_shared/core/flags.ts";
import { listPayerSubscriptions } from "../_shared/premier/subscription-manage.ts";

serveJson("consumer-premier-subscriptions-list", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;
  if (!(await flagOn(admin, "premier_subscriptions"))) return json({ ok: true, enabled: false, subscriptions: [] });
  try {
    return json({ ok: true, enabled: true, subscriptions: await listPayerSubscriptions(admin, user.id) });
  } catch (err) {
    return failWithRequestId("consumer-premier-subscriptions-list", "Couldn't read your Premier. Try again.", err instanceof Error ? err.message : String(err));
  }
});
