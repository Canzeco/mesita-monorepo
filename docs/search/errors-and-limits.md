# Errors and limits

A Google failure is never shown as "nothing found": every search function answers a readable code, and every paid Google call is rate-limited per caller. This page lists what `consumer-places-suggest`, `admin-places-suggest` and the functions around them refuse, and how the apps show it.

## Refusals before Google

| Code | Status | When |
|---|---|---|
| (no code) "Missing sessionToken" | 400 | a search of 2 or more characters with no session token |
| `bad_session_token` | 400 | a session token that is not a UUID; it never reaches Google |
| `unknown_mode` | 400 | a mode other than `fast`, `deep` or `address` (no mode is fast; `mesita` is deep; `address`, on `consumer-places-suggest` only, is the street-address search of [Saved locations](../map/saved-locations.md)) |
| "Missing anchorPlaceId" | 400 | an empty anchor request |

Under 2 characters the answer is an empty list, not an error.

## Google failures

- **Every Google failure is a 502**, rate limits included, with Google's code or `google_unreachable` ("Search is unavailable right now. Try again."). A 429 would invite automatic retries from proxies and SDKs, so Google's own limits never surface as 429.
- **fast** mode answers the 502 whenever its one Autocomplete call fails.
- **deep** mode answers the 502 only when every query it ran failed (Autocomplete's error first); if one query fails, the other's list comes back.
- A failed lookup of Mesita's own catalog during the stamp is 502 `mesita_lookup_failed`.
- **The guest bar** shows "Search is unavailable right now. Try again." with a Try again button on a 502, never "No matches found".
- **The Chat Agent** alone reads a Google failure as "not found", so Chat answers from Mesita.

## The pick

- A Location anchor (`anchorPlaceId`) that Google does not know, or that has no coordinates, is 404 `anchor_not_found`; any other failure is 502 `google_unreachable`.
- A Google preview (`previewPlaceId`) that Google does not know is 404 `preview_not_found`; any other failure is 502 `google_unreachable`.
- What creating the picked place can refuse is [Creation](../creation/README.md).

## Admin's Text Search

`internal-places-discover` answers 400 for an empty or oversized batch. `admin-places-discover`, its super-admin front, passes 400, 404 and 422 through with their error; any other failure, including an internal auth refusal, is 502, so it never reads as the admin's own session failing.

## Rate limits

- **Guest search.** Every `consumer-places-suggest` call (a search, an anchor or a preview) first takes one slot of `google_suggests_per_caller_hour` (Admin › Settings › Etcetera), counted by the signed-in user's id, or else by a keyed hash of the caller's address. Over it the answer is 429 `google_over_query_limit` with `retry_at` and "Too many searches right now. Try again later."; the hit is logged in `app_limit_hits`. The bar shows that line. This is Mesita's own limit, so it is a 429, unlike Google's.
- **Signed-out visitors** never spend a slot: the anonymous gate answers the call empty without sending it ([Callers and caps](callers.md)).
- **Business search.** `business-place-find` takes one slot of a per-account daily budget before any Google spend; over it, 429 `search_budget`.
- **Admin search** has no per-caller limit; it is super-admins only.

How limits are configured and logged is [Admins](../admins/README.md).

## Google's terms

No Google content outlives its request: nothing caches Google results or Details between requests (Google Maps Platform terms). A Mesita place's own copy of Google facts is a different thing, owned by [Places](../places/README.md).
