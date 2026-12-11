# Saved locations

A guest's saved pins. **No client makes or lists them**: Home looks from Current location or a city ([Home, Search and the place cards › Location](../apps/mobile-app-home-search-cards.md#location)). The table, its two Edge Functions and the expiry cron still exist. A pin still stored on a phone is migrated at launch to Current location if Location is allowed, else Monterrey.

## Stored per pin

`public.saved_locations`, one row per guest × pin, at most 8: `lat`, `lng`, `suggested_name`, `custom_name`, `formatted_address`, `name_edited`, `named_at`, `needs_name`, `ordered_at`.

- **EF-only**: RLS on, no policy, client roles hold nothing. `consumer-saved-locations-list` reads the caller's own rows newest first (`ordered_at`); `consumer-location-save` upserts (`front` moves a pin to the front; a backfill writes in place) or removes one (op `remove`), keyed by the session's user id, and refuses a ninth pin (409 `full`).
- **Google's names expire after 30 days** (its terms allow only temporary caching). The daily pg_cron job `expire-saved-location-names` (04:23 UTC, `saved_location_names_expire()`) clears `suggested_name` (unless the guest edited it) and `formatted_address` on rows whose `named_at` is over 30 days old and marks them `needs_name`. `custom_name` never expires.

## `consumer-geocode-reverse`

Names a point; the Location screen calls it for Current location. It takes `precision`: `std` (absent; 3 dp ≈ 110 m, filtered to neighbourhood · sublocality · locality) or `pin` (4 dp ≈ 11 m, unfiltered, signed-in callers only). Answer `{ ok, name, areas, suggestedName, formattedAddress }`.

- Codes: `bad_point` and `bad_precision` 400, `sign_in_required` 401, `google_unreachable` and every `google_<status>` 502; `no_area_name` stays 200 (Google answered, there is no name). The name falls back colonia (neighbourhood · sublocality) → municipality → city + state.
- Every valid call takes one slot of the limit `reverse_geocodes_per_caller_hour` (Admin › Limits), counted by the signed-in user's id or else a keyed hash of the caller's address; over it the answer is 429 `google_over_query_limit` with `retry_at`, and the hit is logged. The app classifies by code, never status.
