# Discover's search bar

The field floating over Discover's map (`SearchBar.tsx`, `SearchResultsPanel.tsx`, `SearchResultRow.tsx` in `apps/web-landing/src/components/guest/search/`). It finds every place, Mesita's or Google's, and every address, and adds a place Mesita lacks through Add's own checkout.

## What it lists

The field finds every place, as the phone's Search bar does (MESITA-7298, Pato 2026-12-17: "include all places, like the searchbar in consumer app … also throw directions and actual google places"). From two letters a results panel opens under the field with two sources in one list:

1. **The places the map loaded** whose names hold every word typed, ignoring accents and case (`name-filter.ts`), at once. Each wears **On Mesita**; the body centres the map on it and clears the field, **Open** opens it.
2. **What Google finds** (`use-suggest.ts` → `lib/api/search-suggest.ts`): `consumer-places-suggest` in fast mode 250 ms after the last key, then deep mode (autocomplete plus text search) after a second's rest, kept when it finds at least as much, biased to the point the map loaded. One session token per search; a pick or a clear starts a new one. A Mesita place the first list already shows is not repeated.
   - **A place on Mesita** wears the green **On Mesita** tag; the body and **Open** open it.
   - **A place not on Mesita** wears the grey **Not on Mesita** tag and a pink **Add** button. The body or Add opens Add's own pre-checkout (`CreateDialog`, the [Add a place](add-a-place.md) page's): the Google preview, the price, a referral code, then Stripe Checkout. Back from Stripe the shell's dialog waits for the place and opens it. With charging off, Add opens the app.
   - **A Location** (a city, a state, a neighbourhood, a postal code, a street address) shows a blue map mark and its kind ("Neighborhood · Monterrey, N.L."), no button. A tap reads its point once (`anchorPlaceId`), frames Google's extent for it (else centres on the point) and loads the map there, as a city pick does.

A press anywhere outside the bar row and the panel puts the panel away (MESITA-7379, Pato 2026-12-18: "if i click outside results of searchbar, hide results again"); the words stay in the field, and focusing the field or typing brings the panel back. A press inside Add's dialog does not count as outside.

While Google looks the panel says "Searching…"; nothing found reads "No places by that name" with Clear search; a failed Google search says so under the map's own matches.

The call goes past the anonymous gate (`invokeAddEF` in `lib/api/_invoke.ts`, the door Add a place already uses): the gate still answers the phone's signed-out Search with an empty list. Every call takes a slot of the server's per-caller limit `google_suggests_per_caller_hour` (Admin › Etcetera); over it the panel reads the failure line.

The address carries the words: `/discover?q=<words>` (or `/?q=`, which sends there) opens with them in the field, filtered and focused with the caret at the end. As the field changes, `q` follows it in place (`history.replaceState`, so Back still leaves the page); a cleared field drops it.
