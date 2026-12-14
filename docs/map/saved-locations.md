# Saved addresses and naming a point

**Saved addresses** are a signed-in guest's Home, Work, Hotel and Other, kept on the server so they follow the guest to every phone (MESITA-6914, 2026-12-14). The phone's Location page shows them in their own card, between Current location and the cities ([Mobile app › Location](../mobile-app/home-search-cards.md#location)). A saved address is a **point**: picked, Home, Search and Social rank around it exactly as around Current location, Nearby included. The guest web has none: it is signed out and picks a city.

**`consumer-geocode-reverse`** turns a point into a place name, for the Current location row.

## Saved addresses

- **The table.** `public.consumer_saved_addresses` (migration `20270201124500_consumer_saved_addresses.sql`): `id` (uuid), `consumer_id`, `address_kind` (`home` · `work` · `hotel` · `other`), `address_line` (the line the guest picked from the search, up to 400 characters), `lat`, `lng`, `created_at`, `updated_at`. EF-only: RLS on, no policies, client roles hold nothing. At most **8** per guest. Closing an account deletes them (`PERSONAL` in `delete-history-free.ts`).
- **The one reader and writer** is `_shared/consumers/saved-addresses.ts`. Every read and write is filtered by the JWT's user id, never a body field, so a guest only ever lists, adds, renames or deletes their own; `saved-addresses.test.ts` pins it.
- **`consumer-saved-addresses-list`**: `POST {}` → `{ ok, addresses: [{ id, kind, line, lat, lng }] }`, oldest first.
- **`consumer-saved-address-save`**: `POST { op: "add", kind, line, lat, lng }`, `{ op: "rename", id, kind }` or `{ op: "remove", id }` → `{ ok, addresses }`, the guest's list after the write. A ninth add is 409 `full`; a bad kind, point or op is 400. An id that is not the caller's changes nothing.
- **The address search** is `consumer-places-suggest` with `mode: "address"` → `{ ok, addresses: [{ placeId, mainText, secondaryText }] }`, at most 8: one Google Autocomplete (New) call per rested term of 3 or more characters, restricted to street addresses (`street_address`, `premise`, `subpremise`, `route`, `intersection`: no places, no cities), biased to the guest's point. The pick reads the point with the same function's `anchorPlaceId` and the same session token, which closes Google's billing session: a whole search and its pick bill as one Details call. Each call takes a slot of `google_suggests_per_caller_hour` (Admin › Limits) like every other search.
- **History.** The first saved pins (`public.saved_locations`, `consumer-saved-locations-list`, `consumer-location-save`, MESITA-2400) were retired in MESITA-6578 and dropped in MESITA-6793 (`20270131210100_saved_locations_drop.sql`), with their 30-day Google name expiry. Saved addresses are a new, smaller table: no pin naming, no expiry job, no order column.

## Naming a point: `consumer-geocode-reverse`

The phone's Location page calls it to name the area under Current location (`reverseGeocodeHere` in `apps/mobile/src/features/discovery/api.ts`), so the row reads "Current location · Tecnológico". mesita.ai never calls it, because every web visitor is signed out and the anonymous gate keeps it quiet; a point picked on the web map reads "Pinned spot".

**Request**: `POST { lat, lng }`. The point is snapped to 3 decimals (about 110 m) and the answer filtered to neighbourhood, sublocality and locality. The `pin` precision, which named a retired saved pin at about 11 m, is gone; a body with any `precision` answers `bad_precision`.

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
