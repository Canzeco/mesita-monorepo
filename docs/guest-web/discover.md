# Discover

Discover is the guest web's one browsing screen, at `/`: a Google map of Mesita's places, a search field that filters the places the map loaded, a way to jump to a city, and the places as cards. From tablet width up the cards sit in a column beside the map; on a phone they are a carousel floating over the map's foot. A card's two buttons ask for the app. Tapping a card opens the place as a modal over the map. A **Memo** button at the right of the search field opens the chat. The map reads one Edge Function, `consumer-places-list`, and makes no Google call of its own beyond the map itself.

## Where it lives

`src/proxy.ts` rewrites `/` to `src/app/(guest)/search/page.tsx`, which draws `components/guest/search/SearchClient.tsx`. Three hooks beside it hold its parts: `use-catalog-load.ts` loads `consumer-places-list` and decides when the map reloads, `use-search-query.ts` holds the search field's words and `?q=`, and `use-clear-window.ts` measures the clear window (below). `/search`, `/home` and `/home/*` answer 308 to `/`, keeping `?q=`. The browser tab reads "Discover · Mesita" (`guest.title.discover`) and the canonical address is `/`. The page renders per request (`force-dynamic`).

## From `md`: map and places column

The map fills the space between the left edge (from `lg` the side bar) and a **places column** at the right (`clamp(340px, 36%, 480px)` wide, light grey `#fafafa`, a hairline at its left).

Over the map's top float:

- **The search field**, white, 48px tall, reading "Search places in {city}", and at its right the black **Memo** button ([Memo](#memo)).
- **The city line** (`CityChips` in `SearchCities.tsx`, MESITA-6739), under the field from `md`: **Menu** pinned first (MESITA-6743), then a line of city pills that scrolls sideways, opened on the current city; after that only the visitor scrolls it, a pick never does. **Menu** drops a list of every city with its country, under a heading per continent (MESITA-6746) (the current one bold with a check; Escape or a click outside closes it); then one pill per city, its round flag (the flag clipped to a circle, nothing on it, MESITA-6744) and its name. The city the map is in is the dark pill. A pick flies the map there. On a phone, the cities pop-up.

**The places column** (`SearchListPanel.tsx`) opens with a count line, "**48 places** on the map": what the view loaded, never a total. Then one white card per place, 16px apart (`SearchListRow.tsx`). Every card has the same rows and the same height. Top to bottom:

- **one big photo**, 196px tall, edge to edge across the card, with nothing on it (a place with no photo shows its family emoji or initials);
- three lines, each cut short rather than wrapped: the name in bold, `kind · area` ("Taco restaurant · Tecnológico"), then **Open** in green or **Closed** in red with its hour, and the price ("Open until 3 AM · MX$100–200"). A line with nothing to say keeps its height. No distance (the map already says where) and no Google stars;
- one light line of numbers: Google's reviews, Instagram's followers and Facebook's followers, each a logo, a number and its word (a narrow column shows the logo and the number only). A number we don't have is a dash beside a grey logo;
- under a thin line across the card, the two buttons, 44px tall, 12px apart, Discounts naming its bonus ("Discounts +20%").

After the last card, and in an area with no places, one white row asks "Your place isn't on Mesita? **Add it**" and opens Add a place (MESITA-7113); never on the first load or an error.

Nothing is selected until a pin or a card is tapped. The selected place's card wears an ink ring; the column never scrolls by itself. A card's photos, name or lines select the place and open it. While a load runs the cards fade; the first load shows grey placeholders of the same shape. An area with nothing reads one muted line.

## Below `md`: the map and the carousel

Below `md`, top to bottom (MESITA-6847, Pato: "header location / searchbar / map / bottom menu"): the phone's Mesita header with **the city button** at its right, a dark pill naming the city that opens the city modal; then the map, the rest of the page above the bottom bar. Over the map's top floats the search field ("Search places…", `SearchHeader.tsx`) with the **Memo** button at its right. Over its foot floats **the carousel** (`search-catalog-overlays.tsx`, `SearchRailCard.tsx`): one card per page, capped to a phone's width (30rem) and centred, its neighbours peeking at both edges. Each card is 164px tall: the photo beside the name, the grey line (no distance), Open or Closed with the hour ("· until 03:30", "· opens 13:00"), and the same two buttons, smaller. A Premier place's card wears the Promoted pill and reports its view and tap to `consumer-premier-ad-record`.

- The carousel's centred card is the selected place; scrolling to a card rings its pin without moving the map. A pin tap selects its place and scrolls the carousel to it.
- An area with no places shows the **Add card** alone; its tap opens Add a place ([Add a place](add-a-place.md)). One place shows no ‹ 1/1 › counter.
- While the search field has focus or a query, the carousel hides.

## The two buttons

`SearchRowButtons.tsx`, the same on every card at every width: Reserve · Discounts side by side, each with its icon (a calendar check on Reserve, a percent badge on Discounts). The gap between them is the card's own padding: 12px in the places column, 8px on the carousel card. There is no Like or Share on a card.

- **Reserve** is black (ink `#141414`, white words; Search's row too) when the place takes reservations: `reservations_enabled` is true and it has a phone number (`listCardReservable`). It opens the Reserve modal naming the place.
- **Discounts** is black while the place sells a voucher with a bonus (`cardOfferBoxes`, the phone's rule). It opens the Discounts modal naming the place. Its word is the visitor's language (Discounts, Descuentos, Descontos); Reserve stays English.
- Neither is ever locked: a place that takes no reservations or sells no credits still shows both in colour, and the modal says the rest.

The modals are described in [The frame](frame.md#the-app-modals). Buying credits happens only in the phone app ([Vouchers](../vouchers/README.md)).

## Memo

The black **Memo** button right of the search field, at every width, opens a chat with [Memo](../chat-agent/README.md) (`MemoPanel.tsx`, MESITA-7170). From `md` the chat takes the places column's spot, so the map stays in view; below `md` it covers the screen. The button, the ✕ and Escape close it; the conversation stays until the page is left or reloaded, and nothing is saved.

- It opens with Memo's hello and three questions to tap. Enter sends; Shift+Enter starts a new line. The question goes out with the map's centre, which is what "around here" means: the web never asks where the visitor is.
- **What a visitor can do:** find places and check a day and time against a place's hours. Memo never books here and has no reservations to read: each place it names comes as a card that opens the place, with a **Reserve** button that opens the app's modal.
- **The limits** are a visitor's own, smaller than a member's ([The Ask endpoint](../chat-agent/ask-endpoint.md)). Past one, the chat says so and offers the app. Any failure puts the words back in the field to send again.

## Picking a city

The list is fixed in `lib/cities.ts`, each city a centre and a radius: the phone app's 20 cities (MESITA-7137) under three continents (North America, Europe, Asia), no counts, nothing asked of the backend. No city in China is listed, because Mesita is blocked there. Both pickers open on the continent of the city the map is in, and mark that city bold with a check.

- **Below `md`, the city modal** (`CitiesModal`), opened by the city button: 720px wide at most, a white sheet (24px corners) over a darker blurred window, with the title "Jump to a city", the line "A shortcut: the map flies there." and a round close (MESITA-6949). A pill per continent (black when chosen), then one grid of the continent's cities, each with its country's flag in a circle. A click outside or Escape closes it.

A pick frames the city's circle and loads exactly that circle (MESITA-6912): a city is its centre and a circle that covers it (`radiusKm` in `lib/cities.ts`, 25 km unless the city names a wider one: Los Angeles 40, Houston 35, Ciudad de México 30). The load sends the circle's box (`cityCircleBox`), sized so the server's ring is the circle, so the Map and City lanes rank the whole city whatever the screen's shape. A later pan is the usual view load. The field, the city menu and the city button then name the city until the visitor moves the map. A pick is not saved on the device.

## Where the map opens

At the city stored on the device by an earlier visit (`localStorage` `mesita:guest-location`, `lib/active-location.ts`), else at Distrito Tec in Monterrey (`DISTRITO_TEC_POINT` in `lib/saved-locations.ts`); the label then reads "Monterrey". The web never asks for the device's location by itself and offers no Current location. A visitor whose device still holds "here" from an older visit is asked once per load; if the browser gives nothing, the tab remembers it (`sessionStorage` `mesita:no-fix`) and the next load starts on Distrito Tec at once.

## The one read

`consumer-places-list` (`components/guest/search/catalog-api.ts`) with `{ google: true, familyKeys: [], lat, lng, bounds }`: the centre of the clear part of the map and its visible bounds. The answer is the best places in view, capped by the operator, plus small **dots** for the next ranked places (a dot is a "zoom in here" mark, never a card). Google-only rows (`g:` ids) are dropped. Insecure photo addresses are stripped. A failed load shows "Couldn't load places in this area." with Try again. How the server ranks the map is [Map](../map/README.md).

- **The map reloads when it comes to rest**, at most once per idle interval and only after a big enough move; both tunables come back from the server with each answer. Only the visitor's own moves reload; a resize or a move the page made does not.
- **The camera never teleports.** It moves only on an explicit ask: a city pick, a picked search result, or a pin.
- **A pin takes three taps:** select, fly to it, open it.

## Typing

The field filters by name the places the last load brought, ignoring accents and case (`name-filter.ts`); nothing leaves the browser. From two letters a results panel opens under the field; a row's body centres the map on that place and clears the field, its Open opens the place. No match reads "No places by that name on this map". The field never calls Google: `consumer-places-suggest` is quiet in the anonymous gate ([Search](../search/README.md)).

The address carries the words: `/?q=<words>` opens with them in the field, filtered and focused with the caret at the end. As the field changes, `q` follows it in place (`history.replaceState`, so Back still leaves the page); a cleared field drops it.

## The map and its pins

The Maps JavaScript API through `@vis.gl/react-google-maps`, with raster markers and JSON styles (no `mapId`, no Places library). Each map load is a billed Google Dynamic Maps load. `SearchMap.tsx` draws it; beside it, `SearchMapCanvas.tsx` holds the map and its markers, `search-map-icons.ts` the marker icons and their stacking order, `search-map-camera.tsx` the camera moves and what an idle reports up, `SearchMapReticle.tsx` the search ring, and `search-map-status.tsx` the loading veil and the failed-load report.

- **The pins**, at every width, are disk markers with haloed names (`search-pins.ts`, `SearchMapPinLabels.tsx`; names from zoom 14). No pin carries a Google rating.
- **The clear window** (`sight-frame.ts`): the field and the city menu at the top, and the carousel at the foot on a phone, cover parts of the map. They are measured live, so centring, the load point and "is it on screen" all use the clear part between them.

The key is `NEXT_PUBLIC_GMP_KEY` on the `mesita-web-landing` Vercel project. It is inlined at build time, so a change needs a new build, and its Google Cloud HTTP referrers must allow `mesita.ai/*`. With no key the page shows a plain "The map isn't available" fallback and the cards still load from Distrito Tec or the stored city.

## No Nearby and no Popular

The web has neither: Discover is the map, ranked by the Map and City lanes, so a picked city is already ranked the way the phone ranks one ([Discovery › Home feed](../discovery/home-feed.md#a-picked-city)).

## No filters

Discover has no family chips, no family menu (the city line's **Menu** lists cities) and no locate button. A family filter left in `sessionStorage` (`mesita_map_filters_v6`, `lib/use-map-filters.ts`) from an older visit is cleared on load, so Discover always shows every family.

## Home and the Social feed

Discover is the web's only list of places: `/home` and `/home/*` redirect to `/`. There is no card grid; what sits under `components/guest/home/` is shared parts: the Social rows of a place's Social tab, `LocalDialog`, the card pieces.
