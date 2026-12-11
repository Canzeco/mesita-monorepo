# Saved locations and naming a point

Two server pieces sit beside the Map: **saved locations**, a guest's named pins kept on the server, and **`consumer-geocode-reverse`**, which turns a point into a place name. Saved locations are dormant: the table, its two Edge Functions and its expiry job exist, but no app lists or creates pins today. Home and Search look from Current location or a city in the apps' Location window ([Mobile app › Location](../mobile-app/home-search-cards.md#location), [Guest web](../guest-web/README.md)); a pin an older phone build stored on the device is migrated at launch to Monterrey, or to Current location if Location is already allowed.

## Saved locations

`public.saved_locations`, one row per guest and pin, at most 8 per guest: `lat`, `lng`, `suggested_name`, `custom_name`, `formatted_address`, `name_edited`, `named_at`, `needs_name`, `ordered_at`.

- **Edge Functions only.** RLS is on with no policy, and client roles hold no privileges.
- `consumer-saved-locations-list` (signed-in guests) returns the caller's own rows, newest first (`ordered_at`).
- `consumer-location-save` (signed-in guests) writes one pin: `{ op: "upsert", location, front? }` inserts it or replaces the one with that id (a new pin goes to the front; an existing one moves there only with `front: true`), and `{ op: "remove", id }` deletes it (an unknown id is a no-op). The owner is always the session's user id, never a body field. A ninth pin is refused with 409 `full`; a trigger that raises `saved_locations_full` holds the cap of 8 even under concurrent saves.
- **No client calls either function.** They appear only in the anonymous gate's table (`packages/place-profile/src/lib/anonymous-gate.ts`), which keeps them silent or behind sign-in for visitors.
- **Google's names expire after 30 days**, because Google's terms allow only temporary caching. The daily pg_cron job `expire-saved-location-names` (04:23 UTC, `public.expire_saved_location_names()`) clears `suggested_name` (unless the guest edited it), `formatted_address` and `named_at` on rows named more than 30 days ago, and sets `needs_name`. `custom_name` never expires.

## Naming a point: `consumer-geocode-reverse`

The phone's Location window calls it to name the area under Current location (`reverseGeocodeHere` in `apps/mobile/src/features/discovery/api.ts`), so the row reads "Current location · Tecnológico". mesita.ai never calls it, because every web visitor is signed out and the anonymous gate keeps it quiet; a point picked on the web map reads "Pinned spot".

**Request**: `POST { lat, lng, precision? }`.

- `std` (absent): the point snapped to 3 decimals (about 110 m), the answer filtered to neighbourhood, sublocality and locality.
- `pin`: snapped to 4 decimals (about 11 m), unfiltered, for a signed-in guest only. It names a pin with `suggestedName` (the colonia, else the municipality, else "city, state") and `formattedAddress` ("street number").

**Answer**: `{ ok, name, areas, suggestedName, formattedAddress }`. `name` is the most local of neighbourhood, sublocality and city; `areas` are the nearby areas with their rectangles.

**Codes** (the apps branch on the code, never the status):

| Code | Status | Meaning |
|---|---|---|
| `bad_point`, `bad_precision` | 400 | the request |
| `sign_in_required` | 401 | a `pin` request without a session |
| `google_over_query_limit` | 429 | Mesita's own per-caller limit, with `retry_at` |
| `google_unreachable`, `google_<status>` | 502 | any Google failure, Google's rate limits included |
| `no_area_name` | 200 | Google answered and had no name here; final |

- A broken session is 401 and a suspended guest is refused; no session at all is treated as signed out.
- **Limit.** Every valid call takes one slot of `reverse_geocodes_per_caller_hour` (Admin › Limits), counted by the signed-in user's id, or else a keyed hash of the caller's address. Over it: 429 `google_over_query_limit` with `retry_at`, and the hit is logged.
- One Google Geocoding call per snapped point; repeats are answered from a per-isolate cache, and the app keeps each answer for the visit.
