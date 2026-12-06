// Supabase Edge Function — consumer-saved-places-list
//
// The guest's saves, newest first (Home's Saved row): every id (the browser
// cache adopts them) and the cards of the ones still listed. Its own name
// since MESITA-3042 (it was consumer-activity-list's "saved" scope).
//
// Body: {}
//   → { ids, places, truncated }
//   Bounded (MESITA-6159): the newest SAVED_CAP saves. `truncated` is true when
//   the guest holds more, so the app never reads a cut list as the whole one.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { anonClient } from "../_shared/core/auth.ts";
import { readCards } from "../_shared/social/place-activity-read.ts";

const SAVED_CAP = 100;

serveJson("consumer-saved-places-list", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { env, admin, user } = ctx;
  const viewerId = user.id;

  const { data, error } = await admin
    .from("place_activity")
    .select("place_id")
    .eq("consumer_id", viewerId)
    .eq("kind", "saved")
    .order("created_at", { ascending: false })
    .limit(SAVED_CAP + 1);
  if (error) return failWithRequestId("consumer-saved-places-list", "Couldn't load your saves. Try again.", error, { step: "saved_read" });
  const rows = (data ?? []) as { place_id: string }[];
  const truncated = rows.length > SAVED_CAP;
  const ids = rows.slice(0, SAVED_CAP).map((r) => r.place_id);
  const cardsRes = await readCards(anonClient(env), ids);
  if (!cardsRes.ok) return failWithRequestId("consumer-saved-places-list", "Couldn't load your saves. Try again.", cardsRes.error, { step: "cards_read" });
  const places = ids.flatMap((id) => {
    const c = cardsRes.cards.get(id);
    return c ? [c] : [];
  });
  return json({ ok: true, ids, places, truncated });
});
