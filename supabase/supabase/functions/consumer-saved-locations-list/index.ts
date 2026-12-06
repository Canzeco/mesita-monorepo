// Supabase Edge Function — consumer-saved-locations-list
//
// The signed-in guest's saved pins (MESITA-2400), newest first: the server
// copy of Home's saved locations, so they follow the guest to every device.
// The browser's list is the cache that paints first; the consumer adopts
// this answer on every shell mount (lib/saved-locations.ts › syncSavedLocations).
//
// Body: {} (ignored). Response: { ok: true, locations: SavedLocationWire[] }
//
// Reads only the caller's own rows: the consumer id is the JWT's user id,
// never a body field. Google's names past 30 days are already cleared by the
// daily expire-saved-location-names job, so the row comes back `needsName`
// and the consumer's backfill names it again.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import {
  SAVED_LOCATION_COLUMNS,
  SAVED_LOCATIONS_MAX,
  type SavedLocationRow,
  toWire,
} from "../_shared/consumers/saved-locations.ts";

serveJson("consumer-saved-locations-list", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const { data, error } = await admin
    .from("saved_locations")
    .select(SAVED_LOCATION_COLUMNS)
    .eq("consumer_id", user.id)
    .order("ordered_at", { ascending: false })
    .limit(SAVED_LOCATIONS_MAX);
  if (error) return failWithRequestId("consumer-saved-locations-list", "Couldn't load your saved places. Try again.", error, { step: "saved_locations_read" });

  return json({
    ok: true,
    locations: ((data ?? []) as SavedLocationRow[]).map(toWire),
  });
});
