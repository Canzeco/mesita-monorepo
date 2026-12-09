# Saved locations

Home's pins. A saved location is a point Home ranks from ([The Home feed](home-feed.md)): no radius, no chips, no circle.

## Making one

- The guest types a place (Google Autocomplete) or taps an Around you row: that only moves a map; they drag it under a fixed centre pin and confirm. Nothing is saved before the confirm.
- **The name comes from the final pin, never the typed query.** The picker reverse-geocodes the map centre once it rests (`consumer-geocode-reverse` at `precision: "pin"`) and fills the name field until the guest edits it; the four quick names (Home, Work, Gym, Family) fill it too, and a typed name is never reset. A spot with no address reads "No address here"; Save waits for the address lookup. Shown as `customName ?? suggestedName ?? "Saved location"`.
- A refused location permission offers Open Settings.

## Stored per pin

`public.saved_locations`, one row per guest × pin, at most 8: `lat`, `lng`, `suggested_name`, `custom_name`, `formatted_address`, `name_edited`, `named_at`, `needs_name`, `ordered_at`.

- **EF-only**: RLS on, no policy, client roles hold nothing. `consumer-saved-locations-list` reads the caller's own rows newest first (`ordered_at`); `consumer-location-save` upserts (`front` moves a pin to the front; a backfill writes in place) or removes one (op `remove`), keyed by the session's user id, and refuses a ninth pin (409 `full`).
- **A ninth pin makes room** (`pinToDrop` in `useSavePin`, MESITA-5983). Before a new pin saves into a list of 8, the oldest pin with no `customName` that is not the active location is removed, then the new one is upserted. With 8 named pins (or the only unnamed one active) the save waits and the picker says "8 saved · remove one first". On a 409 `full` (another device saved meanwhile) the app re-reads the list once and tries again.
- **Google's names expire after 30 days** (its terms allow only temporary caching). The daily pg_cron job `expire-saved-location-names` (04:23 UTC, `saved_location_names_expire()`) clears `suggested_name` (unless the guest edited it) and `formatted_address` on rows whose `named_at` is over 30 days old and marks them `needs_name`; they are named again the next time the guest opens Home. `custom_name` never expires.

## The Location screen

`apps/mobile/src/features/discovery` (MESITA-5986).

- Its search asks Google once typing rests 250 ms and from 2 characters, biased to the active point (Distrito Tec when there is none), shows at most 8 rows, and says "No matches" only when the search answered empty, never when it failed. A term is asked once per app run. One Google session token covers the typing; it renews after every pick (`consumer-places-suggest` does not yet forward it on the anchor call).
- Each saved pin row has a trash button with a confirm: it hides the pin at once and puts it back if the call fails.
- Use my location reads the permission first, so a guest who turned Location on in Settings goes straight to the fix, and the "Location is off" hint clears when the app returns to the foreground.
- A chosen Current location follows the phone: at launch and on every return to the foreground (`features/discovery/location-context.tsx`, `MOVED_M`; `device.ts` holds only the `findDevice` and `metresBetween` helpers), when permission is already granted (it never asks) and the phone moved 100 m or more, it takes the new point, never overriding a choice made while the fix loaded.

## `consumer-geocode-reverse`

Takes `precision`: `std` (absent; 3 dp ≈ 110 m, filtered to neighbourhood · sublocality · locality, for Current location and Around you) or `pin` (4 dp ≈ 11 m, unfiltered, signed-in callers only). Answer `{ ok, name, areas, suggestedName, formattedAddress }`.

- Codes: `bad_point` and `bad_precision` 400, `sign_in_required` 401, `google_unreachable` and every `google_<status>` 502; `no_area_name` stays 200 (Google answered, there is no name). The name falls back colonia (neighbourhood · sublocality) → municipality → city + state.
- Every valid call takes one slot of the limit `reverse_geocodes_per_caller_hour` (Admin › Limits), counted by the signed-in user's id or else a keyed hash of the caller's address; over it the answer is 429 `google_over_query_limit` with `retry_at`, and the hit is logged. The app classifies by code, never status.
