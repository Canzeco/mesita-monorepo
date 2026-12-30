// Supabase Edge Function — consumer-my-places-list
//
// MESITA-8062: the signed-in guest's own places, for Mesita Wallet and Mesita:
// the ones they added, hold credit at, or have paid at, and
// never another place. The last used first; at most 200, the ones holding
// credit kept first. docs/functions/my-places.md.
//
// Body: {}
// Response: { ok: true, places: [{ place_id, name, photo_url, card_color, currency,
//   credits_cents, spendable_cents, pending_cents, refund_cents,
//   can_remove, pay_bill, buy, gift, reserve, last_used_at,
//   visits, visits_goal, reward_line: null, card_owed: false (always) }] }
//   401 sign_in · 500 my_places_unavailable (the log says which half failed)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, noStore, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { readMyPlaces } from "../_shared/my-places/list.ts";

const FN = "consumer-my-places-list";

serveJson("consumer-my-places-list", async (req) => {
  const ctx = await requireConsumerRequest(req, { signIn: "Sign in to see your places" });
  if (ctx instanceof Response) return ctx;
  try {
    return noStore(json({ ok: true, places: await readMyPlaces(ctx.admin, ctx.user.id) }));
  } catch (err) {
    const requestId = crypto.randomUUID();
    console.error(`[${FN}]`, JSON.stringify({ request_id: requestId, code: "my_places_unavailable", error: errorMessage(err) }));
    return json({ ok: false, code: "my_places_unavailable", error: "We could not load your places. Your credits are safe.", request_id: requestId }, 500);
  }
});
