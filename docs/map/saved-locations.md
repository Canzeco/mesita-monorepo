# Saved locations and naming a point

**`consumer-geocode-reverse`** turns a point into a place name. It sat beside **saved locations**, a guest's named pins kept on the server, which are retired: their two Edge Functions, `consumer-saved-locations-list` and `consumer-location-save`, left `main` in MESITA-6578, and the cloud copies are deleted three days later by `cleanup-retired-efs.sh`. Home and Search look from Current location or a city in the apps' Location window ([Mobile app › Location](../mobile-app/home-search-cards.md#location), [Guest web](../guest-web/README.md)); a pin an older phone build stored on the device is migrated at launch to Monterrey, or to Current location if Location is already allowed.

## Saved locations, retired

- **Nothing reads or writes `public.saved_locations`.** It held 0 rows when its functions were retired, and no app had called them since 2026-12-07.
- **What is left:** the table, its 30-day name expiry (`public.saved_location_names_expire()`, the daily pg_cron job `expire-saved-location-names`) and its pgTAP test. A follow-up migration drops all three. Until then, closing an account leaves the table alone (`KEPT` in `delete-history-free.ts`), because nothing can write a row to it.

## Naming a point: `consumer-geocode-reverse`

The phone's Location window calls it to name the area under Current location (`reverseGeocodeHere` in `apps/mobile/src/features/discovery/api.ts`), so the row reads "Current location · Tecnológico". mesita.ai never calls it, because every web visitor is signed out and the anonymous gate keeps it quiet; a point picked on the web map reads "Pinned spot".

**Request**: `POST { lat, lng }`. The point is snapped to 3 decimals (about 110 m) and the answer filtered to neighbourhood, sublocality and locality. The `pin` precision, which named a saved location's pin at about 11 m, left with saved locations; a body with any `precision` answers `bad_precision`.

**Answer**: `{ ok, name, areas, suggestedName, formattedAddress }`. `name` is the most local of neighbourhood, sublocality and city; `areas` are the nearby areas with their rectangles. `suggestedName` (the colonia, else the municipality, else "city, state") and `formattedAddress` ("street number") stay in the answer so an installed app keeps its shape; the phone reads only `name`.

**Codes** (the apps branch on the code, never the status):

| Code | Status | Meaning |
|---|---|---|
| `bad_point`, `bad_precision` | 400 | the request |
| `google_over_query_limit` | 429 | Mesita's own per-caller limit, with `retry_at` |
| `google_unreachable`, `google_<status>` | 502 | any Google failure, Google's rate limits included |
| `no_area_name` | 200 | Google answered and had no name here; final |

- A broken session is 401 and a suspended guest is refused; no session at all is treated as signed out.
- **Limit.** Every valid call takes one slot of `reverse_geocodes_per_caller_hour` (Admin › Limits), counted by the signed-in user's id, or else a keyed hash of the caller's address. Over it: 429 `google_over_query_limit` with `retry_at`, and the hit is logged.
- One Google Geocoding call per snapped point; repeats are answered from a per-isolate cache, and the app keeps each answer for the visit.
