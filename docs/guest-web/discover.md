# Discover

Discover is the guest web's one browsing screen, at `/discover`: a Google map of Mesita's places, a search field that finds any place (Mesita's or Google's) and any address, a way to jump to a city, and the places as cards. From tablet width up the cards sit in a column beside the map; on a phone they are a carousel floating over the map's foot. A card's buttons ask for the app. Tapping a card opens the place as a modal over the map. The map reads one Edge Function, `consumer-places-list`; the search field reads `consumer-places-suggest`, the phone's Search lane.

## Where it lives

`src/app/(guest)/discover/page.tsx` draws `components/guest/search/SearchClient.tsx`. Four hooks beside it hold its parts: `use-catalog-load.ts` loads `consumer-places-list` and decides when the map reloads, `use-search-query.ts` holds the field's words and `?q=`, `use-suggest.ts` asks Google for them, `use-rail-pager.ts` the carousel's page, and `use-clear-window.ts` measures the clear window (below). `src/proxy.ts` sends `/` there with a 307, and `/search`, `/home` and `/home/*` with a 308, each keeping `?q=`. The browser tab reads "Discover · Mesita" (`guest.title.discover`) and the canonical address is `/discover`. The page renders per request (`force-dynamic`).

## From `md`: map and places column

The map fills the space between the left edge and a **places column** at the right (420px wide, 540px from `lg`, on white, a hairline at its left).

Over the map's top float:

- **The search field**, white, a hairline and thin shadow (MESITA-7446), 48px tall, reading "Search places in {city}", and at its right, while Memo chat is open, the black **Memo** button ([Memo on the web](memo.md); hidden today, MESITA-7217).
- **The city line** (`CityChips` in `SearchCities.tsx`, MESITA-6739), under the field from `md`: **Menu** pinned first (MESITA-6743), then a line of city pills that scrolls sideways, its two edges fading so a pill slides out of sight instead of being cut (MESITA-7380), opened with the current city in its middle; a pick, from the line or from Menu, slides that city to the middle (MESITA-7174); moving the map never scrolls it. **Menu** drops a 360px list (MESITA-7380): a find field on top, focused, that filters by city or country name, accents ignored ("No city by that name" when nothing matches); then every city by continent, Mexico first (MESITA-7403), each continent's heading pinned while its cities scroll under it, each row the round flag, the city and its country on a second line, the current one bold with a plum round check; the arrow keys move a highlight and Enter picks it, Escape, Menu (an X while open) or a click outside closes it. Then one pill per city, its round flag (the flag clipped to a circle, nothing on it, MESITA-6744) and its name. The city the map is in is the dark pill. A pick flies the map there. On a phone, the cities pop-up.

**The places column** (`SearchListPanel.tsx`) opens with the count in a white box of its own, a pin and "**48 places** on the map" (Pato, MESITA-7403): what the view loaded, never a total. Then one white card per place, 12px apart (`SearchListRow.tsx`). Every card is a wide row, about 190px tall, 216px from `lg` (Pato, MESITA-7438, MESITA-7439), with the same rows:

- **the photo** at the left, 132px wide (192px from `lg`), the card's height, to its edge (MESITA-7450), bare (a place with no photo shows its family emoji or initials);
- at its right, top to bottom, three lines, each cut short rather than wrapped: the name in bold, `kind · area` ("Taco restaurant · Tecnológico"), then **Open** in green or **Closed** in red with its hour, and the price ("Open until 3 AM · MX$100–200"). A line with nothing to say keeps its height. No distance (the map already says where) and no Google stars;
- three equal gray boxes, 13px (Pato, MESITA-7410): Google's reviews, Instagram's and Facebook's followers, each a centred logo and number. A number we don't have is a dash beside a grey logo;
- Reserve, black, 40px tall, the details' full width.

A Premier place wears a pink pill, "★ Premier", beside its name. Under the photo and the details runs the bonus strip, the card's full width ([The buttons](#the-buttons)).

After the last card one white row asks "Your place isn't on Mesita? **Add it**" and opens `/add` (MESITA-7174); an area with no places shows one big pink-tinted card instead (MESITA-7444); never on the first load or an error.

Nothing is selected until a pin or a card is tapped. The selected place's card wears an ink ring; the column never scrolls by itself. A tap anywhere on a card but its buttons selects and opens the place. While a load runs the cards fade; the first load shows grey placeholders of the same shape. An area with nothing reads one muted line.

## Below `md`: the map and the carousel

Below `md`, top to bottom (MESITA-6847, Pato: "header location / searchbar / map / bottom menu"): the phone's Mesita header with **the city button** at its right, a pink pill naming the city that opens the city modal; then the map, the rest of the page above the bottom bar. Over the map's top floats the search field ("Search places…", `SearchHeader.tsx`) (the **Memo** button at its right is hidden today). Over its foot floats **the carousel** (`search-catalog-overlays.tsx`, `SearchRailCard.tsx`): one card per page, capped to a phone's width (30rem) and centred, its neighbours peeking at both edges. Each card is 180px tall, with or without a strip: the photo beside the name, the grey line (no distance), Open or Closed with the hour ("· until 03:30", "· opens 13:00") and Reserve, then the bonus strip under that row. A Premier place's card wears the pink Premier pill beside its name and reports its view and tap to `consumer-premier-ad-record`.

- The carousel's centred card is the selected place; scrolling to a card rings its pin without moving the map. A pin tap selects its place and scrolls the carousel to it.
- An area with no places shows the **Add card** alone; its tap opens [Add](add-a-place.md). One place shows no ‹ 1/1 › counter.
- While the search field has focus or a query, the carousel hides.

## The buttons

`SearchRowButtons.tsx`, the same on every card at every width. There is no Like or Share on a card, and no mention of Pay Bill.

- **Reserve** is black, alone in the card's details, with its calendar check. It is never locked: a place that takes no reservations still shows it, and the Reserve modal naming the place says the rest.
- **The bonus strip** sits under the card's photo-and-details row, the card's full width, 8px in: up to two buttons side by side, Reserve's height and corner. **Buy Bonus** is green (`buy-credits`) and **Bid Bonus** blue (`bid-credits`), dark words on both. Each is a big bold percent and a small label on one line: "+20% Buy Bonus", "+50% Bid Bonus", in English in every language.
- The percent is the best bonus the place offers now, by the phone's rule (`cardBonuses`): Buy the highest bonus among the vouchers on sale, Bid the bonus a bid starts at (the row's `offers.bid_pct`, sent only where [Bids](../bids/README.md) are on and the place takes them). No vouchers, no Buy; no bids, no Bid; one alone takes the full width; neither, no strip.
- Both bonus buttons open the Discounts modal naming the place: the web sells nothing.

The modals are described in [The frame](frame.md#the-app-modals). Buying credits happens only in the phone app ([Vouchers](../vouchers/README.md)).

## Picking a city

The list is fixed in `lib/cities.ts`, each city a centre and a radius: the phone app's 24 cities (MESITA-7137, MESITA-7467) under three continents (North America, Europe, Asia), no counts, nothing asked of the backend. No city in China is listed, because Mesita is blocked there. Both pickers open on the continent of the city the map is in, and mark that city bold with a check.

- **Below `md`, the city modal** (`CitiesModal`), opened by the city button: 720px wide at most, a white sheet (24px corners) over a darker blurred window, with the title "Jump to a city", the line "A shortcut: the map flies there." and a round close (MESITA-6949). A pill per continent (plum when chosen), then one grid of the continent's cities, each with its country's flag in a circle. A click outside or Escape closes it.

A pick frames the city's circle and loads exactly that circle (MESITA-6912): a city is its centre and a circle that covers it (`radiusKm` in `lib/cities.ts`, 25 km unless the city names a wider one: Los Angeles 40, Bali 40, Houston 35, Ciudad de México 30). The load sends the circle's box (`cityCircleBox`), sized so the server's ring is the circle, so the Map row ranks the whole city whatever the screen's shape. A later pan is the usual view load. The field, the city menu and the city button then name the city until the visitor moves the map.

## Where the map opens

At the city stored on the device by an earlier visit (`localStorage` `mesita:guest-location`, `lib/active-location.ts`), else at Distrito Tec in Monterrey (`DISTRITO_TEC_POINT` in `lib/saved-locations.ts`); the label then reads "Monterrey". The web never asks for the device's location by itself and offers no Current location. A visitor whose device still holds "here" from an older visit is asked once per load; if the browser gives nothing, the tab remembers it (`sessionStorage` `mesita:no-fix`) and the next load starts on Distrito Tec at once.

## The one read

`consumer-places-list` (`components/guest/search/catalog-api.ts`) with `{ google: true, familyKeys: [], lat, lng, bounds }`: the centre of the clear part of the map and its visible bounds. The answer is the best places in view, capped by the operator, plus small **dots** for the next ranked places (a dot is a "zoom in here" mark, never a card). Google-only rows (`g:` ids) are dropped. Insecure photo addresses are stripped. A failed load says so, with Try again. How the server ranks the map is [Map](../map/README.md).

- **The first load never waits on the map** (MESITA-7451): its first rest, else 1.2s after its bounds, else 3s.
- **The map reloads when it comes to rest**, at most once per idle interval and only after a big enough move (both server tunables). Only the visitor's own moves reload.
- **The camera never teleports.** It moves only on an explicit ask: a city pick, a picked search result or Location, or a pin.
- **A pin takes three taps:** select, fly, open.

## Typing

The field finds any place, on Mesita or not, and any address, as the phone's Search bar does: [Discover's search bar](search-bar.md).

## The map and its pins

The Maps JavaScript API through `@vis.gl/react-google-maps`, with raster markers and JSON styles (no `mapId`, no Places library). Each map load is a billed Google Dynamic Maps load. `SearchMap.tsx` draws it; beside it, `SearchMapCanvas.tsx` holds the map and its markers, `search-map-icons.ts` the marker icons and their stacking order, `search-map-camera.tsx` the camera moves and what an idle reports up, `SearchMapReticle.tsx` the search ring, and `search-map-status.tsx` the loading veil and the failed-load report.

- **The pins**, at every width, are disk markers with haloed names (`search-pins.ts`, `SearchMapPinLabels.tsx`; names from zoom 14). No pin carries a Google rating.
- **The clear window** (`sight-frame.ts`): the field and the city menu at the top, and the carousel at the foot on a phone, cover parts of the map. They are measured live, so centring, the load point and "is it on screen" all use the clear part between them.

The key is `NEXT_PUBLIC_GMP_KEY` on the `mesita-web-landing` Vercel project. It is inlined at build time, so a change needs a new build, and its Google Cloud HTTP referrers must allow `mesita.ai/*`. With no key a plain "The map isn't available" shows and the cards still load.

## No Nearby and no Popular

The web has neither: Discover is the map, ranked by the Map row, which starts with the same numbers as the City row the phone's Home reads ([Discovery › Home feed](../discovery/home-feed.md#a-picked-city)).

## No filters

Discover has no family chips, family menu or locate button. A family filter left in `sessionStorage` (`mesita_map_filters_v6`, `lib/use-map-filters.ts`) from an older visit is cleared on load, so Discover always shows every family.

## Home and the Social feed

What sits under `components/guest/home/` is shared parts: the Social rows of a place's Social tab, `LocalDialog`, the card pieces.
