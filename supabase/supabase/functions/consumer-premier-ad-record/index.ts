// Supabase Edge Function — consumer-premier-ad-record
//
// MESITA-4460. Home and the Map report an ad slot that reached the screen
// (impression) or a guest who opened it (tap). One call, one counter step.
// The function ignores a place that is not on a paid Premier plan.
//
// COUNTED ONCE PER VIEWER (MESITA-6159). The door is open to the public
// project key, so the count is the viewer's, not the call's: the viewer is the
// signed-in guest's id, else a keyed hash of the address the edge saw (never
// stored in clear). Each (viewer, place, kind) takes one slot of
// premier_ad_records_per_caller_day with that triple as the take's ref: the
// same viewer's repeat inside the day answers ok and counts nothing, and a
// viewer past the number is refused 429 (logged in app_limit_hits). A caller
// with neither an id nor an address is ignored. A take that cannot be asked
// fails open: the count is a panel number, never money.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { consumerOrAnonymousRequest } from "../_shared/core/request.ts";
import { callerLimitSubject, limitHashKey, limitSubjectHash, limitTake } from "../_shared/core/limits.ts";
import { isUuid } from "../_shared/places/place-id.ts";

const LIMIT = "premier_ad_records_per_caller_day";

serveJson("consumer-premier-ad-record", async (req) => {
  const ctx = await consumerOrAnonymousRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJsonOr<{ place_id?: unknown; kind?: unknown }>(req, {});
  const placeId = body.place_id;
  const kind = body.kind;
  if (!isUuid(placeId) || (kind !== "impression" && kind !== "tap")) {
    return json({ ok: true, ignored: true });
  }

  const viewer = await callerLimitSubject(req, ctx.env, ctx.user?.id ?? null);
  if (viewer === null) return json({ ok: true, ignored: true });
  // The act: this viewer, this place, this kind, as a uuid-shaped hash.
  const act = (await limitSubjectHash(limitHashKey(), `premier-ad:${viewer}:${placeId}:${kind}`)).slice(0, 32);
  const ref = `${act.slice(0, 8)}-${act.slice(8, 12)}-${act.slice(12, 16)}-${act.slice(16, 20)}-${act.slice(20, 32)}`;
  const take = await limitTake(ctx.admin, LIMIT, viewer, ref);
  if (take.status === "refused") {
    return json({ ok: false, code: "limit", retry_at: take.retryAt, error: "Too many ad reports" }, 429);
  }
  if (take.status === "failed") console.warn(`[consumer-premier-ad-record] ${LIMIT}: ${take.error}`);
  if (take.status === "allowed" && take.again) return json({ ok: true, again: true });

  const { error } = await ctx.admin.rpc("premier_ad_record", { p_place: placeId, p_kind: kind });
  if (error) {
    console.error("[premier-ad]", error.message);
    return json({ ok: false, error: "could not record the ad" }, 500);
  }
  return json({ ok: true });
});
