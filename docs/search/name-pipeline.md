# The Name pipeline

How a typed name becomes a list of results. The pipeline asks Google, joins every Google hit to Mesita's catalog by Google Place ID, gates the rows, and keeps Google's order (with one exception on the guest bar). It has two modes, **fast** (Autocomplete alone) and **deep** (Autocomplete plus Text Search). The entry points are `runConsumerNamePipeline`, `runAdminNamePipeline` and `businessNameItems` in `_shared/discovery/name-pipeline.ts`, and the Chat Agent's `nameGooglePlaces` in `name-chat-lookup.ts` beside it; the fast and deep searches (`runFastSearch`, `runDeepSearch`, `deepOutage`) are in `name-search.ts`, the lane row, merge and Popularity order (`LaneItem`, `mergeNameDeepQueries`, `demoteGoogleUnderFloor`) in `name-lane.ts`, the mode and input checks (`resolveMode`) in `name-request.ts`, and the Google calls, gates and catalog stamp in `name-pipeline-google.ts`. Which caller uses which mode and caps is [Callers and caps](callers.md).

## Google's name is canonical

- Mesita never searches its own places by name, and no name is embedded. Google's name finds a place and labels it; `places.name` is Mesita's copy.
- A Google hit Mesita holds (same `google_place_id`, active and open for business) comes back **as the Mesita place**, with its Mesita id, slug, Premier tier and its own catalog card. A prediction joins a Mesita place by Google Place ID, never by name; an ID the place no longer has still joins it ([its history](../places/data-model.md#the-google-id-and-its-history)).
- A Google hit Mesita does not hold comes back as a **Google-only** row (`state: "not_in_mesita"`) with a Google card.
- A place neither Autocomplete nor Text Search returns is not found.

## Step by step

1. **Read the request.** The text is trimmed and cut at 120 characters, so a paste is searched by its first words. Under 2 characters the answer is an empty list and Google is not called. A session token (a client-minted UUID, by which Google bills a typing session) is required.
2. **Ask Google.**
   - **fast**: one Autocomplete call, capped.
   - **deep**: Autocomplete and Text Search as two independent, capped queries. A cap of 0 turns that source off.
   - Neither call takes a country; the caller's point, when sent, only biases the results. Nearby Search is never called.
3. **Classify.** Autocomplete returns places and Locations in one call; the row's Google `types` decide which, without a Details call while typing. Text Search rows are places by construction.
4. **Gate the places** (`gatedGoogleKind`). A Google place must have a type from one of the twenty-five families and clear the hidden stored floors on rating, reviews and Google score. On the guest bar, a Google establishment that fails only the type test (a school, an office, a park, a hospital) becomes a **Location** instead of being dropped, so a guest can search their school to find places near it. A food place under the stored floors still drops.
5. **Stamp against the catalog** (`stampGoogleAgainstCatalog`). Each place row is looked up by Google Place ID among Mesita's places. A Mesita row carries its catalog card; a Google-only row gets Google's listing facts (type, price, stars and count, open now, short address, phone, website, Maps link).
6. **Fill Google-only cards on a budget.** An Autocomplete row has no listing facts, so it needs one Place Details call, which also applies the place-type and Active checks. A row Text Search already returned reuses that listing (`detailsTargets`); Details runs only for the first Google-only rows the lane can show, and rows past that drop. The session token never rides these Details calls, because Google ends a session at the first Details that carries it.
7. **Apply the Active check last.** Every surviving row, Mesita or Google, must be open for business (`OPERATIONAL`). Unknown does not pass. See [Discovery › The model › Always-on rules](../discovery/the-model.md#always-on-rules).
8. **Merge.** In deep mode the two lists are concatenated, Autocomplete first then Text Search, and duplicates drop; the earlier source keeps the slot (`mergeNameDeepQueries`).
9. **Order.** Google's order is kept, with one exception on the guest bar (below).
10. **Answer.** `{ ok, predictions, caller, mode, idleSec }`. `idleSec` tells the bar how long to wait after the last keystroke before searching, since a client cannot read config.

## The Minimum Google order (guest bar only)

At the lane's exit, every Google-only place row whose Google score is under the **Minimum Google** (`name.popularityFloor`, read at `params.popularity.root`) moves after every other row, keeping its own order (`demoteGoogleUnderFloor`, shared rule `clearsPopularityFloor`). Nothing is removed, so an exact name is always found. Mesita places and Locations never move. A floor of 0 turns it off. One `search-lane` log line per request records the floor and how many rows were demoted (`popularityDemoted`) or had no numbers (`popularityUnknown`). Admin and Business keep Google's order. Home, the Map and the Chat Agent never read this floor.

## Two entities: places and Locations

A result is a **place** or a **Location**. A Location is a city or region from Autocomplete, or, on the guest bar, a non-food Google place as above. Only the guest bar receives Locations (`name.locations`, on by default); every other caller is places only, and drops Location rows before any Details call is spent on them. A Location carries no Mesita id and no coordinates while typing; it wears a location icon and is never a pin.

## The pick

What the guest bar does when a row is picked. The server side is two extra requests to the same function; the screen side is [Mobile app › Home, Search and the place cards](../mobile-app/home-search-cards.md).

- **A Location**: the app sends `anchorPlaceId`; one Details call returns its coordinates and viewport, carrying the bar's session token so Google bills the typing and the pick as one Autocomplete session. The map fits that viewport.
- **A Mesita place**: the map pans to it and it becomes card one, added in front of the ring's results.
- **A Google-only place**: it never lands on the map, which holds Mesita places only. The pick opens its Add page (`/place/add-place`) at once with a Google preview (`previewPlaceId`: one Details call and the first photo, plus `addable`, whether this guest may add it), then the guest can create the place and open its profile. Adding a place is [Creation](../creation/README.md).

## What gets embedded instead

Names are never embedded. Each ready place has one embedding over its Semantic Summary (name, category, About, zone and city, address, price level), used only by the Deep pipeline ([Chat agent › The Deep pipeline](../chat-agent/deep-pipeline.md)). The About itself (`places.description`) is what a guest reads and is never embedded on its own.
