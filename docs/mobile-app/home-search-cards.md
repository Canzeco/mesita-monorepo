# Home, Search and the place cards

How the phone's two browsing tabs look and behave: Home's ranked column of place cards, the Location page, the place card itself, Search's map, and the share code every place link carries. Which places come back and in what order is the server's ([Discovery](../discovery/README.md), [Search](../search/README.md), [Map](../map/README.md)); this page is how the phone shows them. The web copies this card at phone width, so the phone is its source.

Look: [Design system](design-system.md) (MESITA-7617).

## Home

- **The layout.** The white header row (MESITA-6967), then two bars: **Places · Social**, two rounded boxes, the chosen dark (`lens-bar.tsx`); under it the families row, hidden on Social: Menu pinned, then All and every family (`family-strip.tsx`). Menu opens the Categories window. A family narrows Places, and each family is its own list. A tap on the lit family clears it back to All, here and on Search's family chips (`selectChip`, `selectMapChip` in `location-context.tsx`). Then one column of place cards, 8pt apart. Social's feed shows under the same header and bars ([Social](../social/README.md)). A temporary score label shows on cards only while Admin › Discovery › Score overlay is on; it is off by default, and a rank with no `showScores` hides it.
- **The bar is Places · Social, for a city and for a point** (Pato, 2026-12-14, MESITA-6958: too few places for two lists; `CITY_BAR`, `POINT_BAR`, `SPLIT_POINT_BAR` in `families.ts`). For a city, **Places** is the city's circle ranked by the City row (`rankMode: "city"`, MESITA-6912, [Home feed › A picked city](../discovery/home-feed.md#a-picked-city)), with no distance on the cards and the same order on every pull. For a point it is the Proximity row, good places around the guest ([One Home list](../discovery/one-home-list.md)); the phone asks `rankMode: "nearby"` (`pointLens`), and a card shows no distance past 50 km. Nearby and Popular are hidden, not deleted: `SPLIT_POINT_BAR` with a server row for each brings them back. The default, Distrito Tec reading "Monterrey", is the Monterrey city.
- **Home opens on Places.** The bar's Home tab, tapped from another tab or from Social, lands on Places with All (`openHome` in `features/discovery/location-context.tsx`). A link that names `nearby` or `popular` opens Places.
- **A pull at the top reloads the feed** with a new seed, so the ranking draws a new order with unseen places first. The old cards stay until the new ones land. The app's ring spins at the top while it reloads, and under the last card while the next batch loads.
- **Scrolling the cards down folds the families row away**; the lens bar stays under the header. A scroll back up, reaching the top, or picking another lens or family, or a reload, brings the row back. A failed pull keeps the old list and says so. The error state's Try again is not a reload: same seed, same order. The bars stay pinned; only the cards scroll.
- **One banner closes each batch.** After the last card of each batch, and after the last card once nothing is left, Home shows the same banner (`promosOf` in `home-batches.ts`, `HomeBanner` in `add-place-row.tsx`): Search's Add card (MESITA-6956), compact at half a place card's height (`AddCard compact`, MESITA-6959): "Not added to Mesita yet?" (MESITA-6964) beside **⚡ Add a place**, which opens `/place/add`. Search keeps the full-size card.
  - Home shows no add price. Liked and Social carry no banner.

## Location

The Location page (`screens/location-screen.tsx`, route `app/location/`) is its own page with the drawn header and Back, pushed from Home's and Search's location box, never a window (Pato, 2026-12-14, MESITA-6940). Mesita only; Business has no Location. Three white cards on grey, each titled, with a pink pill naming its lenses (`location-card.tsx`): **Places · Social**, as Home's bar; Nearby · Popular · Social on a point's cards only with `SPLIT_POINT_BAR` (MESITA-6945). No pick-on-map.

- **Current location**: one row with a red pin. Permission is asked only on its tap; once refused, the next tap opens Settings. Chosen, the row names the area under the fix and follows the phone past 100 m.
- **Saved addresses** (`saved-addresses-list.tsx`), signed in only: each as a row, icon (house, briefcase, bed, pin) and name (Home, Work, Hotel, Other) over its line, the chosen one ink with a check, then **Save an address** (hidden at 8). A saved address is a point: Home and Search rank around it; it never follows the phone. A **long press** renames or deletes it. The list lives on the server ([Map › Saved addresses](../map/saved-locations.md)).
- **Save an address** (`save-address-screen.tsx`, `app/location/save.tsx`), its own page: a search for street addresses only (3 characters, one call per rested term), the results; a pick closes the keyboard and puts in their place **Name it** (Home · Work · Hotel · Other) and **Save and use it**, which saves the point, makes it the location and leaves both pages. A ninth is refused.
- **Cities** (`cities-list.tsx`), "Saved for you: each one is a circle over the whole city.": one grid, two to a row, each city with its country's flag; the chosen one is ink. No country is named: the flag says it (Pato, MESITA-7137). Flags are drawn SVG (`flag.tsx`): iOS draws flag emoji as "?" here. The cities of the country nearest the current choice come first, the rest keep the list's order. A pick becomes the location and goes back.
- **The 24 cities** (`cities.ts`; MESITA-7137, MESITA-7282, MESITA-7467), the same on mesita.ai: Mexico City, Monterrey, Guadalajara · New York, Los Angeles, Chicago, Houston, San Francisco, Miami, Austin, Seattle, Boston · Toronto · London, Paris, Madrid, Barcelona, Rome, Berlin, Amsterdam · Tokyo, Singapore, Bali, Dubai. Each a centre and a circle (25 km unless it names its own).
- The choice is kept in plain storage, `mesita.location`. Home's box wears a mark for the kind of choice (`location-mark.tsx`, MESITA-7137): a city its country's flag, a saved address a bookmark, Current location a red pin. It reads the city's name ▾, "Current location", or the saved address's name in the guest's language (the choice keeps its `savedId`; a rename of the chosen one renames Home's box). The default, Distrito Tec, reads "Monterrey" with the Monterrey row chosen, as on the web, and is the Monterrey city: Home and Search rank Monterrey's circle from its centre (MESITA-6912).
- **An older stored choice is migrated at launch** (`migrateStoredChoice` in `cities.ts`): Current location, a saved address and a city are kept; "Ciudad de México" becomes "Mexico City"; a dropped city, pin or autocomplete pick becomes Monterrey, then Current location if already allowed. Location is never asked at launch, and a choice made meanwhile stands.

## The place card

On Home the photo and the info box sit side by side, and under that row runs the bonus strip (`features/discovery/components/place-card.tsx`). A Premier place wears a pink pill with dark words, "★ Premier", beside its name, on one line; nothing sits on the photo. In the info box, under the name and facts:

1. **The like bar**, when someone liked the place: up to three faces and one sentence ("Ana and 7,012 others like this"), at Reserve's height, no box (`likes-bar.tsx`). The faces and their order are the server's; a face is the photo, else the initials, else the no-photo face. A tap opens the place. Never on the map card or a Google-only card.
2. **Reserve**, alone on its row, black, with its calendar check. It names a live table's status when the guest holds one here. No reservations, no row.
3. **Like · Share** (a Google-only card shows **Add** instead). Share sends the place's link with the guest's share code.

**The bonus strip** is the card's full width, under the photo and the info box: up to two buttons side by side, the card's own height and corner.

- **Buy Bonus**, green (`buy-credits`), dark words: "+20% Buy Bonus". The percent is the highest bonus among the vouchers the place sells now. It opens the place's buy page (`/place/<id>/offers`).
- **Bid Bonus**, blue (`bid-credits`), dark words: "+50% Bid Bonus". The percent is the bonus a bid starts at ([Bids](../bids/README.md)), sent by the server as `offers.bid_pct` only where bids are on and the place takes them. It opens the bid page (`/pay/bid`).
- The percent is big and bold, the label small beside it, one line, one weight, in English in every language.
- A place with no vouchers has no Buy; one that takes no bids no Bid; one alone takes the full width; with neither there is no strip. A card never mentions Pay Bill: that lives on Pay.

The rule is one function for the phone and the web, `cardBonuses` (`packages/place-profile/src/lib/offers.ts`).

The web's wide grid card is a wide-screen layout, not this card ([Guest web](../guest-web/README.md)).

## Search

- **A picked city frames its circle.** The first load sends the circle's box, so the Map row ranks exactly the city; a later pan is the usual view load. Search has no Nearby or Popular.
- **The map is the page.** Floating on it: one pill (Search icon · field with Clear · a round grey Locate, gone with the chips while the bar is open, MESITA-7137; `search-header.tsx`) with a black Memo pill beside it (hidden today), then Menu pinned (red-edged when a family is picked, MESITA-6975/6978) and the family chips beside it, All first; bar and chips 82% white (`colors.mapGlass`). The sight is the middle of the clear window between the chips and the cards, with a ring that pulses while a load runs. A load goes out at the sight with the clear window as `bounds`. A pan reloads when the map rests, at most once per `reloadIdleSec` and only past `reloadMinViewportPct` of the last view (both the server's tunables); any move cancels a pending reload, and a failed load keeps the last set on screen.
- **Dots** (`map-pins.tsx`): one size; black, purple for Premier or credits on sale, blue for you, pink when selected. A map card shows Reserve, then the same bonus strip under its photo and details; no Like or Share. A tap selects, flies to the sight, then opens; no tap moves the camera natively (`moveOnMarkerPress` off). Swiping the rail selects the pin. Typing shows the results box and the results' pins in place of the catalog's; a place pick anchors the map there as card one; a location pick fits that location. The Google search session token is renewed after every pick or clear.
- **The verb is Add.** Every phone string about a new place says Add (Agregar, Adicionar), as mesita.ai does (MESITA-6890; MESITA-6752 had made it Create). Admin keeps Create.
- **Add a place is the last row of the results.** The slim black "Not on Mesita yet? · Add a place" row sits under the results and under No matches; never while the first answer loads or on an error. A tap opens the Add screen with the typed text and the map's point (`results-panel.tsx`).
- **The card rail.** One card a page, centred, with the Add card ("Add a new place to Mesita"; white glass, dark words, black button, MESITA-7115; Home's says "Not added to Mesita yet?", unshadowed, MESITA-6970) first, off-screen to the left. A small white ‹ x/n › box (MESITA-6977) above the centred card steps one card, as a swipe does; the pin follows. The map card is the Home card in its `map` form (`search-card.tsx`): photo and info side by side, the name on one line, the facts, then Reserve | Discounts and Like · Share pinned to its foot, no like bar. Every map card is one height (`MAP_CARD_HEIGHT`), so a place with neither button never shrinks the rail. The map's cards have no border, the centred one included (Pato, MESITA-7387); their shadow lifts them.

## The place's Tags

Each family chip in a place's Overview › Tags wears the family's bundled picture, the same as Home's and Search's chips (`shared/src/components/family-pictures.ts`), then its name. The family's emoji is never drawn as text, because iOS drew one as "?". A family with no picture shows its name alone ([Families](../families/README.md)).

## Share codes

Every place link a member shares ends in `?s=` and the member's share code: 8 letters and digits with no look-alikes, made on first ask by `consumer-share-code-get` (table `share_codes`). It is not the member number and names nobody.

1. A link with a code opened in the app (`features/auth/share.ts`) records one open through `consumer-share-open-track` (`share_opens`: code, place and a random id for this install; never an account or a location).
2. The code is kept on the install for 30 days, first link wins. A guest already signed in captures nothing.
3. At sign-in the app hands it to `consumer-phone-signin`, which credits the account in `share_signups` only when the account was made in the last 60 minutes, the link was opened within 30 days, and the code is someone else's (`_shared/social/share-codes.ts`). One credit per guest.

There is no reward and no screen for it: the numbers (opens and new guests per code and per place) are read in the database.
