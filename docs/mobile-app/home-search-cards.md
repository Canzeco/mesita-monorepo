# Home, Search and the place cards

How the phone's two browsing tabs look and behave: Home's ranked column of place cards, the Location window, the place card itself, Search's map, and the share code every place link carries. Which places come back and in what order is the server's ([Discovery](../discovery/README.md), [Search](../search/README.md), [Map](../map/README.md)); this page is how the phone shows them. The web copies this card at phone width, so the phone is its source.

## Home

- **The layout.** The dark header row (the wordmark and the location box), then two bars: **Nearby · Popular · Social**, three equal segments with icons, the chosen one ink (`lens-bar.tsx`); under it the families row, hidden on Social: Menu pinned, then All and every family (`family-strip.tsx`). Menu opens the Categories window. A family narrows the chosen lens, and each lens-and-family pair is its own list. A tap on the lit family clears it back to All, here and on Search's family chips (`selectChip`, `selectMapChip` in `location-context.tsx`). Then one column of place cards. Social's feed shows under the same header and bars ([Social](../social/README.md)). A temporary score label shows on cards only while Admin › Discovery › Score overlay is on; it is off by default, and a rank with no `showScores` hides it.
- **A picked city locks Nearby and Popular** (Pato, 2026-12-14, MESITA-6912: "Popular is not that algorithm; block them"). While the location is a city, Home lists the city's circle ranked by the Map and City lanes (`rankMode: "city"`, [Home feed › A picked city](../discovery/home-feed.md#a-picked-city)), with no distance on the cards and the same order on every pull. Nearby and Popular stay on the bar, greyed with a lock and neither lit (`lens-bar.tsx`); a tap says "Nearby and Popular need your location." with **Use current location**, which asks for Location at that tap and switches Home to Current location on Nearby (refused or no fix: the Location window opens). Social is unchanged. The default, Distrito Tec reading "Monterrey", is the Monterrey city.
- **Home opens on Nearby.** The bar's Home tab, tapped from another tab or from Popular or Social, lands on Nearby with All (`openHome` in `features/discovery/location-context.tsx`). A tap on Home while on Nearby does nothing. A link that names a lens keeps it.
- **A pull at the top reloads the feed** with a new seed, so the ranking draws a new order with unseen places first. The old cards stay until the new ones land. The system's pull wheel is hidden; the app's ring spins at the top while it reloads, and under the last card while the next batch loads.
- **Scrolling the cards down folds the families row away**; Nearby · Popular · Social stay under the header. A scroll back up, reaching the top, or picking another lens or family, or a reload, brings the row back. A failed pull keeps the old list and says so. The error state's Try again is not a reload: same seed, same order. The bars stay pinned; only the cards scroll.
- **One banner closes each batch.** After the last card of each batch, and after the last card once nothing is left, Home shows the same banner (`promosOf` in `home-screen.tsx`, `HomeBanner` in `add-place-row.tsx`): one black box exactly a card's height holding two dark boxes side by side (MESITA-6714: no pink, both asks in one box; MESITA-6721: side by side; the web's `HomeBanner` matches).
  - **Add your place** ("Run a restaurant or bar?") opens Add a place (`/place/add`). Find your place (`/place/upgrade`) is no longer reached from Home.
  - **Earn 50%** ("Know local restaurants that aren't on Mesita?") opens Me › Referrals ([Referrals](../referrals/README.md)).
  - Home shows no add price; the Add screen does. Liked and Social carry no banner.

## Location

The Location window (`features/discovery/screens/location-screen.tsx`) has three parts, in this order: Current location, Saved, and the cities (Pato, 2026-12-14, MESITA-6914). There is no pick-on-map.

- **Current location**, one row on top. Permission is asked only on its tap; once refused, the next tap goes to Settings. Once chosen, the row names the area under the fix, and the choice follows the phone when it moves 100 m or more.
- **Saved** (`components/saved-addresses-list.tsx`), signed-in guests only: each saved address as a row, its icon (house, briefcase, bed, pin) and its name (Home, Work, Hotel, Other) over its address line, the chosen one ink with a check, then **Save an address** (hidden at 8). A saved address is a point: picked, Home and Search rank around it as around Current location, Nearby and Popular open; it never follows the phone. A **long press** renames it (another of the four names) or deletes it (`decision:` long press, not swipe: the window scrolls and holds the continent tabs). The list lives on the server and follows the guest to every phone ([Map › Saved addresses](../map/saved-locations.md)).
- **Save an address** (`components/save-address.tsx`), the window's second step: a back row, a search box for street addresses only (no places, no cities; 3 characters, one call per rested term), the results, a line that a whole city is picked from Cities, then, once a result is tapped, **Name it** with Home · Work · Hotel · Other and **Save and use it**, which reads the point, saves it and makes it the location. A ninth is refused with a line to delete one first.
- **The city list** (`components/cities-list.tsx`, the same design as the web's): a hint, continent tabs, each country as a caption with its colour dot, and its cities in two columns, each city's mark on a disc in the country colour. `features/discovery/cities.ts` is a hand copy of `apps/web-landing/src/lib/cities.ts`: a change starts on the web and is copied here. Colours are theme `countryColors`; names are `guest.search.cities.<iso>`, the web's keys. A pick makes Home and Search the city's circle: its centre and `radiusKm` (25 km unless the city names a wider one; `CITY_RADIUS_KM`, `cityCircleBox`), the web's numbers. A city with no places shows Home's usual empty state.
- The choice is kept in plain storage, `mesita.location`. Home's box reads the city's name ▾, "Current location", or the saved address's name in the guest's language (the choice keeps its `savedId`; a rename of the chosen one renames Home's box). The default, Distrito Tec, reads "Monterrey" with the Monterrey row chosen, as on the web, and is the Monterrey city: Home and Search rank Monterrey's circle from its centre (MESITA-6912).
- **An older stored choice is migrated at launch** (`migrateStoredChoice` in `cities.ts`): Current location, a saved address and a city are kept; a stored pin or autocomplete pick becomes Monterrey at once, and Current location if Location is already allowed. Location is never asked at launch, and a choice made meanwhile stands.

## The place card

On Home the photo and the info box sit side by side (`features/discovery/components/place-card.tsx`). In the info box, under the name and facts:

1. **The like bar**, when someone liked the place: up to three faces and one sentence ("Ana and 7,012 others like this"), at Reserve's height, no box (`likes-bar.tsx`). The faces and their order are the server's; a face is the photo, else the initials, else the no-photo face. A tap opens the place. Never on the map card or a Google-only card.
2. **Reserve | Discounts** on one row as two equal halves, each with its icon (a calendar check, a percent badge); one alone takes the row. The words shrink before they clip. Reserve is red and names a live table's status when the guest holds one here. Discounts is green ("Descuentos" in Spanish) and opens the place page, where the buttons are Reserve · Buy Credits · Bid Credits. No Reserve and no credits, no row.
3. **Like · Share** (a Google-only card shows **Add** instead). Share sends the place's link with the guest's share code.

The web's wide grid card (4:3 photo, shown only behind a pasted place address) is a wide-screen layout, not this card ([Guest web](../guest-web/README.md)).

## Search

- **A picked city frames its circle.** The first load sends the circle's box, so the Map and City lanes rank exactly the city; a later pan is the usual view load. Search has no Nearby or Popular.
- **The map is the page.** Floating on it: the white bar (Locate · the field with Clear · Ask AI; `search-header.tsx`), then Menu pinned and the family chips beside it, All first. The sight is the middle of the clear window between the chips and the cards, with a ring that pulses while a load runs. A load goes out at the sight with the clear window as `bounds`. A pan reloads when the map rests, at most once per `reloadIdleSec` and only past `reloadMinViewportPct` of the last view (both the server's tunables); any move cancels a pending reload, and a failed load keeps the last set on screen.
- **Pins.** A pin tap selects, flies to the sight, then opens; no tap moves the camera natively (`moveOnMarkerPress` off). Swiping the rail selects the pin. Typing shows the results box and the results' pins in place of the catalog's; a place pick anchors the map there as card one; a location pick fits that location. The Google search session token is renewed after every pick or clear. Ask AI is the [Chat agent](../chat-agent/README.md).
- **The verb is Add.** Every phone string about a new place says Add (Agregar, Adicionar), as mesita.ai does (MESITA-6890; MESITA-6752 had made it Create). Admin keeps Create.
- **Add a place is the last row of the results.** The slim black "Not on Mesita yet? · Add a place" row sits under the results and under No matches; never while the first answer loads or on an error. A tap opens the Add screen with the typed text and the map's point (`results-panel.tsx`).
- **The card rail.** One card a page, centred, with the black Add card ("Add a new place to Mesita") first, off-screen to the left. A small ‹ x/n › box above the centred card steps one card, as a swipe does; the pin follows. The map card is the Home card in its `map` form (`search-card.tsx`): photo and info side by side, the name on one line, the facts, then Reserve | Discounts and Like · Share pinned to its foot, no like bar. Every map card is one height (`MAP_CARD_HEIGHT`), so a place with neither button never shrinks the rail.

## The place's Tags

Each family chip in a place's Overview › Tags wears the family's bundled picture, the same as Home's and Search's chips (`src/components/family-pictures.ts`), then its name. The family's emoji is never drawn as text, because iOS drew one as "?". A family with no picture shows its name alone ([Families](../families/README.md)).

## Share codes

Every place link a member shares ends in `?s=` and the member's share code: 8 letters and digits with no look-alikes, made on first ask by `consumer-share-code-get` (table `share_codes`). It is not the member number and names nobody.

1. A link with a code opened in the app (`features/auth/share.ts`) records one open through `consumer-share-open-track` (`share_opens`: code, place and a random id for this install; never an account or a location).
2. The code is kept on the install for 30 days, first link wins. A guest already signed in captures nothing.
3. At sign-in the app hands it to `consumer-phone-signin`, which credits the account in `share_signups` only when the account was made in the last 60 minutes, the link was opened within 30 days, and the code is someone else's (`_shared/social/share-codes.ts`). One credit per guest.

There is no reward and no screen for it: the numbers (opens and new guests per code and per place) are read in the database.
