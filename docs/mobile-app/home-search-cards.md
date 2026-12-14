# Home, Search and the place cards

How the phone's two browsing tabs look and behave: Home's ranked column of place cards, the Location page, the place card itself, Search's map, and the share code every place link carries. Which places come back and in what order is the server's ([Discovery](../discovery/README.md), [Search](../search/README.md), [Map](../map/README.md)); this page is how the phone shows them. The web copies this card at phone width, so the phone is its source.

## Home

- **The layout.** The dark header row (the wordmark and the location box), then two bars: **Nearby · Popular · Social** (a city: **Places · Social**), equal segments with icons, the chosen one ink (`lens-bar.tsx`); under it the families row, hidden on Social: Menu pinned, then All and every family (`family-strip.tsx`). Menu opens the Categories window. A family narrows the chosen lens, and each lens-and-family pair is its own list. A tap on the lit family clears it back to All, here and on Search's family chips (`selectChip`, `selectMapChip` in `location-context.tsx`). Then one column of place cards. Social's feed shows under the same header and bars ([Social](../social/README.md)). A temporary score label shows on cards only while Admin › Discovery › Score overlay is on; it is off by default, and a rank with no `showScores` hides it.
- **A city reads Places · Social; a point Nearby · Popular · Social** (Pato, 2026-12-14, MESITA-6945: Places, Nearby, Popular and Social are four segments, "but always either (places) or (nearby and popular) are hidden"; `CITY_BAR`, `POINT_BAR` in `families.ts`). **Places** is the city's circle ranked by the Map and City lanes (`rankMode: "city"`, MESITA-6912, [Home feed › A picked city](../discovery/home-feed.md#a-picked-city)), with no distance on the cards and the same order on every pull. Nothing is locked. Places remembers no lens: a point picked later opens on Nearby, or stays on Social. Social is unchanged. The default, Distrito Tec reading "Monterrey", is the Monterrey city.
- **Home opens on Nearby.** The bar's Home tab, tapped from another tab or from Popular or Social, lands on Nearby with All (`openHome` in `features/discovery/location-context.tsx`). A tap on Home while on Nearby does nothing. A link that names a lens keeps it.
- **A pull at the top reloads the feed** with a new seed, so the ranking draws a new order with unseen places first. The old cards stay until the new ones land. The system's pull wheel is hidden; the app's ring spins at the top while it reloads, and under the last card while the next batch loads.
- **Scrolling the cards down folds the families row away**; the lens bar stays under the header. A scroll back up, reaching the top, or picking another lens or family, or a reload, brings the row back. A failed pull keeps the old list and says so. The error state's Try again is not a reload: same seed, same order. The bars stay pinned; only the cards scroll.
- **One banner closes each batch.** After the last card of each batch, and after the last card once nothing is left, Home shows the same banner (`promosOf` in `home-screen.tsx`, `HomeBanner` in `add-place-row.tsx`): one black box exactly a card's height holding two dark boxes side by side (MESITA-6714: no pink, both asks in one box; MESITA-6721: side by side; the web's `HomeBanner` matches).
  - **Add your place** ("Run a restaurant or bar?") opens Add a place (`/place/add`). Find your place (`/place/upgrade`) is no longer reached from Home.
  - **Earn 50%** ("Know local restaurants that aren't on Mesita?") opens Me › Referrals ([Referrals](../referrals/README.md)).
  - Home shows no add price; the Add screen does. Liked and Social carry no banner.

## Location

The Location page (`screens/location-screen.tsx`, route `app/location/`) is its own page with the drawn header and Back, pushed from Home's and Search's location box, never a window (Pato, 2026-12-14, MESITA-6940). Mesita only; Business has no Location. Three white cards on grey (Pato: "make sections more modular"), each titled, with a pink pill naming the lenses it gives (`location-card.tsx`): a point **Nearby · Popular · Social**, a city **Places · Social**, as Home's bar (MESITA-6945). No pick-on-map.

- **Current location**: one row. Permission is asked only on its tap; once refused, the next tap opens Settings. Chosen, the row names the area under the fix and follows the phone past 100 m.
- **Saved addresses** (`saved-addresses-list.tsx`), signed in only: each as a row, icon (house, briefcase, bed, pin) and name (Home, Work, Hotel, Other) over its line, the chosen one ink with a check, then **Save an address** (hidden at 8). A saved address is a point: Home and Search rank around it, Nearby and Popular open; it never follows the phone. A **long press** renames or deletes it (`decision:` not swipe, the page scrolls). The list lives on the server ([Map › Saved addresses](../map/saved-locations.md)).
- **Save an address** (`save-address-screen.tsx`, `app/location/save.tsx`), its own page: a search for street addresses only (3 characters, one call per rested term), the results, then **Name it** (Home · Work · Hotel · Other) and **Save and use it**, which saves the point, makes it the location and leaves both pages. A ninth is refused.
- **Cities** (`cities-list.tsx`), "Saved for you: each one is a circle over the whole city." (Pato: "cities are basically pre-saved circles"): all at once, three to a row, in colour blocks with no headings, tabs or search. Each cell is a name and a dot; the chosen one is ink. Blocks: Mexico green, United States blue, Canada red, Europe orange, Asia yellow (`countryColors`); the block holding the city nearest the current choice leads (`orderedBlocks`).
- **The phone's 31 cities** (`cities.ts`; Pato: "only north america or europe for the moment", then Asia, and ten for the United States): Mexico City, Monterrey, Guadalajara · New York, Los Angeles, Chicago, Houston, Dallas, Austin, San Francisco, Miami, Boston, Seattle · Toronto, Montréal, Vancouver · London, Paris, Madrid, Barcelona, Rome, Milan, Berlin, Munich, Amsterdam, Lisbon · Tokyo, Seoul, Singapore, Bali (Denpasar, 30 km, `decision:`), Dubai. The guest web keeps its longer list (`decision:` not cut here). A pick ranks the city's circle: centre and `radiusKm` (25 km by default; `CITY_RADIUS_KM`, `cityCircleBox`).
- The choice is kept in plain storage, `mesita.location`. Home's box reads the city's name ▾, "Current location", or the saved address's name in the guest's language (the choice keeps its `savedId`; a rename of the chosen one renames Home's box). The default, Distrito Tec, reads "Monterrey" with the Monterrey row chosen, as on the web, and is the Monterrey city: Home and Search rank Monterrey's circle from its centre (MESITA-6912).
- **An older stored choice is migrated at launch** (`migrateStoredChoice` in `cities.ts`): Current location, a saved address and a city are kept; "Ciudad de México" becomes "Mexico City"; a dropped city, pin or autocomplete pick becomes Monterrey, then Current location if already allowed. Location is never asked at launch, and a choice made meanwhile stands.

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
