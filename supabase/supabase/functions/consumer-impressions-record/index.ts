// Supabase Edge Function — consumer-impressions-record
//
// MESITA-7470 (Pato: "how many times a place is saw, even if i didn't clicked
// the profile"). The phone and the guest web report the place cards that were
// on a guest's screen: half the card, for one second. The app counts a place
// once in 30 minutes and sends what it gathered in batches.
//
// Body: { source: "home" | "search" | "memo" | "social",
//         place_ids: uuid[] (the first 50; each place once) }
// Response: { ok: true }, also when there was nothing to count.
//
// A COUNT, NEVER A LOG: place_impressions_add moves one number per place, hour
// and source. Who saw the card is never written. It is no Enrich or Update
// vote, no Social event, and the score does not read it.
//
// Open to a visitor with no session, capped per caller
// (impression_batches_per_caller_hour): past it nothing is counted and the
// answer is the same, so a script learns nothing. A take that cannot be asked
// lets the batch through: this is a panel number, never money. The test
// guest's are not counted, as their views are not.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { consumerOrAnonymousRequest } from "../_shared/core/request.ts";
import { callerLimitSubject, limitTake } from "../_shared/core/limits.ts";
import { impressionBatch } from "../_shared/social/impressions.ts";

serveJson("consumer-impressions-record", async (req) => {
  const ctx = await consumerOrAnonymousRequest(req);
  if (ctx instanceof Response) return ctx;
  const batch = impressionBatch(await readJsonOr<Record<string, unknown>>(req, {}));
  if (!batch || ctx.testGuest) return json({ ok: true });

  const caller = await callerLimitSubject(req, ctx.env, ctx.user?.id ?? null);
  if (caller === null) return json({ ok: true });
  const take = await limitTake(ctx.admin, "impression_batches_per_caller_hour", caller);
  if (take.status === "refused") return json({ ok: true });
  if (take.status === "failed") console.warn(`[consumer-impressions-record] ${take.error}`);

  const { error } = await ctx.admin.rpc("place_impressions_add", { p_place_ids: batch.placeIds, p_source: batch.source });
  if (error) return failWithRequestId("consumer-impressions-record", "Couldn't record that. Try again.", error.message);
  return json({ ok: true });
});
