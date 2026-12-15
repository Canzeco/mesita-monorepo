// Supabase Edge Function — consumer-place-share-track
//
// MESITA-3206: a signed-in guest shared a place or copied its link. One row per
// guest per place; a repeat only moves shared_at. Business Views counts them.
//
// Body: { place_id: uuid }
// Response: { ok: true }
// Errors: 400 bad JSON or place_id not a uuid · 404 place gone or not listed
// (MESITA-6159) · 500 the listed read or the upsert failed. A test guest
// (MESITA-4931) gets { ok: true } and nothing is recorded.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { readPlaceListed } from "../_shared/places/place-listed-read.ts";
import { isUuid } from "../_shared/places/place-id.ts";

serveJson("consumer-place-share-track", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user, testGuest } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);

  const listed = await readPlaceListed(admin, placeId);
  if (!listed.ok) {
    console.error("[consumer-place-share-track]", listed.error);
    return json({ ok: false, error: "unavailable" }, 500);
  }
  if (!listed.listed) return json({ ok: false, error: "place not found" }, 404);

  if (testGuest) return json({ ok: true }); // counts nowhere (MESITA-4931)
  const { error } = await admin.from("place_shares").upsert(
    { consumer_id: user.id, place_id: placeId, shared_at: new Date().toISOString() },
    { onConflict: "consumer_id,place_id" },
  );
  if (error) {
    // 23503: the place (or the guest's row) does not exist.
    return json({ ok: false, error: `place_shares: ${error.message}` }, error.code === "23503" ? 404 : 500);
  }
  return json({ ok: true });
});
