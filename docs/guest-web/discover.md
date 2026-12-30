# Discover

Discover is the guest web's one browsing screen, at `/discover` and at one address per city ([A page per city](seo.md#a-page-per-city)): a Google map of Mesita's places, a search field that finds any place (Mesita's or Google's) and any address, a way to jump to a city, and the places as one list. From tablet width up the field and the list are a white panel over the map's left; on a phone the map is the top third and the list the rest. Tapping a row opens the place as a modal over the map. The map reads one Edge Function, `consumer-places-list`; the search field reads `consumer-places-suggest`, the phone's Search lane.

## Where it lives

`components/guest/search/GuidePage.tsx` draws `SearchClient.tsx` for every address. Hooks beside it hold its parts: `use-guide-city.ts` holds the city and its address, `use-catalog-load.ts` loads `consumer-places-list` and decides when the map reloads, `use-search-query.ts` holds the field's words and `?q=`, `use-suggest.ts` asks Google for them, and `use-clear-window.ts` measures the clear window (below). `src/proxy.ts` sends `/` there with a 307, and `/search`, `/home` and `/home/*` with a 308, each keeping `?q=`. The browser tab reads "Mesita Guide · Mesita", or the city's title. The page renders per request (`force-dynamic`).

## The four kinds of place

Two separate facts make four kinds (Pato, 2026-12-30, MESITA-8156: "Normal, Premier, Partners, Premier + Partners"). **Premier** is a place that paid to be shown higher. **Mesita Partner** is a place that accepts prepayments, so it has Add to Wallet. `placeKind` in `search-pins.ts` is the one rule the list and the map read; a product hidden in Capabilities marks nobody.

| Kind | On the map | In the list |
| --- | --- | --- |
| Normal | a 14px ink dot | name and `kind · area` |
| Partner | a 22px green dot | "Mesita Partner" in green, and Add to Wallet |
| Premier | its photo, 48px, in a pink ring | "Premier" in pink |
| Premier + Partner | that photo with a green dot at its corner | "Premier · Partner", and Add to Wallet |

A Partner is a place with a voucher on sale that carries a bonus (`cardOfferBoxes`), and never a Google-only row.

**The quick filter** (`KindChips.tsx`, MESITA-8161) is one row under the search field: **All · Premier · Partners** (Pato, 2026-12-30, MESITA-8168: "es all, Premiere y Partners"), all three even while no place is one. It filters the list and the map together. A place that is both shows under Premier and under Partners. The server filters (`kind` on `consumer-places-list`, `_shared/discovery/map-kind.ts`) over every place in view, before the cut to the best ones, so a Partner far down the order still shows. The choice lasts until the page is left. A product hidden in Capabilities has no chip, and with both hidden there is no row. An empty answer says "No Premier places here yet." or "No Partners here yet." with **Show all**.

## From `md`: the map and the panel

The map fills the page. Over its left floats **the panel**, white, 344px wide (392px from `lg`), 24px from the edges, at most as tall as the page: the search field (grey, 50px, "Search places in {city}"; the black **Memo** button at its right is hidden today, MESITA-7217), then the list.

**The city line** (`CityChips.tsx`, MESITA-6739) floats over the map's top, right of the panel, from `md`: **Menu** pinned first (MESITA-6743), then a line of city pills that scrolls sideways, its two edges fading so a pill slides out of sight instead of being cut (MESITA-7380), opened with the current city in its middle; a pick, from the line or from Menu, slides that city to the middle (MESITA-7174); moving the map never scrolls it. **Menu** drops a 360px list (MESITA-7380): a find field on top, focused, that filters by city or country name, accents ignored ("No city by that name" when nothing matches); then every city by continent, Mexico first (MESITA-7403), each continent's heading pinned while its cities scroll under it, each row the round flag, the city and its country on a second line, the current one bold with a plum round check; the arrow keys move a highlight and Enter picks it, Escape, Menu (an X while open) or a click outside closes it. Then one pill per city, cities with places first (MESITA-8167), its round flag (the flag clipped to a circle, nothing on it, MESITA-6744) and its name. The city the map is on is the dark pill; none once the visitor moves the map away. A pick flies the map there. On a phone, the cities pop-up.

## Below `md`: the map over the list

Under the phone's header the map takes the top third. Under it are the search field with **the city button** at its right, a pink pill that opens the city pop-up ("Cities" when the map is on none), and the list, which scrolls. While the field is in use the city button steps aside, and the results cover the map too, so they stay clear of the keyboard.

## The list

`SearchListPanel.tsx`, the same at every width: what the view loaded, best first as the server ranked it. While the map is on the city in the address, the page's heading is its first line. One row a place (`SearchListRow.tsx`), at least 80px tall, a hairline between.

- A 48px round photo (the family emoji or initials with none), the name, `kind · area`, and a third line only for a Premier place or a Partner.
- **Add to Wallet**, green, at the right of a Partner's row. It opens that place's vouchers at app.mesita.ai, sign in first.
- No Reserve (Pato: "Mesita Guide. Not reservations."), hours, price, followers, distance or Google stars. The place's page has them.
- The last row is pink, **Add a place to Mesita Guide**, and opens `/add` (MESITA-8168). An area with no places shows one big pink-tinted card instead (MESITA-7444): "No places in {city} yet." after a city pick, else "No places here yet.", over the same words as a button; never on the first load or an error.

Nothing is selected until a pin or a row is tapped; the selected row is grey. A pin's tap, or a picked result, brings its row into view on a phone; from `md` the list never scrolls by itself. While a load runs the rows fade; the first load shows grey placeholders. An `ad` row reports its view and its tap to `consumer-premier-ad-record`.

## Picking a city

The list is fixed in `lib/cities.ts`, each city a centre and a radius: the phone app's 24 cities (MESITA-7137, MESITA-7467) under three continents (North America, Europe, Asia), no counts, nothing asked of the backend. No city in China is listed, because Mesita is blocked there. Both pickers open on the continent of the city the map is in, and mark that city bold with a check.

- **Below `md`, the city modal** (`CitiesModal`), opened by the city button: 720px wide at most, a white sheet (24px corners) over a darker blurred window, with the title "Jump to a city", the line "A shortcut: the map flies there." and a round close (MESITA-6949). A pill per continent (plum when chosen), then one grid of the continent's cities, each with its country's flag in a circle. A click outside or Escape closes it.

A pick frames the city's circle and loads exactly that circle (MESITA-6912): a city is its centre and a circle that covers it (`radiusKm` in `lib/cities.ts`, 25 km unless the city names a wider one: Los Angeles 40, Bali 40, Houston 35, Ciudad de México 30). The load sends the circle's box (`cityCircleBox`), sized so the server's ring is the circle, so the Map row ranks the whole city whatever the screen's shape. A later pan is the usual view load. The field, the city menu and the city button then name the city until the visitor moves the map. The address becomes the city's, in place: Back leaves the Guide, and the map, filter and list stay (MESITA-8167).

## Where the map opens

On the city in the address. On plain `/discover`, at the city stored on the device by an earlier visit (`localStorage` `mesita:guest-location`, `lib/active-location.ts`), else on Monterrey; a city opens as its whole circle. The web never asks for the device's location by itself and offers no Current location. A visitor whose device still holds "here" from an older visit is asked once per load; if the browser gives nothing, the tab remembers it (`sessionStorage` `mesita:no-fix`).

## The one read

`consumer-places-list` (`components/guest/search/catalog-api.ts`) with `{ google: true, familyKeys: [], lat, lng, bounds, kind? }`: the centre of the clear part of the map and its visible bounds. The answer is the best places in view, capped by the operator, plus small **dots** for the next ranked places (a dot is a "zoom in here" mark, never a card). Google-only rows (`g:` ids) are dropped. Insecure photo addresses are stripped. A failed load says so, with Try again. How the server ranks the map is [Map](../map/README.md).

- **The first load never waits on the map** (MESITA-7451): an opening city loads at once, renewing the list the page brought without a flicker or an error; else the map's first rest, 1.2s after its bounds, or 3s.
- **The map reloads when it comes to rest**, at most once per idle interval and only after a big enough move (both server tunables). Only the visitor's own moves reload.
- **The camera never teleports.** It moves only on an explicit ask: a city pick, a picked search result or Location, or a pin.
- **A pin takes three taps:** select, fly, open.

## Typing

The field finds any place, on Mesita or not, and any address, as the phone's Search bar does: [Discover's search bar](search-bar.md).

## The map and its pins

The Maps JavaScript API through `@vis.gl/react-google-maps`, with raster markers and JSON styles (no `mapId`, no Places library). Each map load is a billed Google Dynamic Maps load. `SearchMap.tsx` draws it; beside it, `SearchMapCanvas.tsx` holds the map and its markers, `search-map-icons.ts` the marker icons and their stacking order, `search-map-camera.tsx` the camera moves and what an idle reports up, `SearchMapReticle.tsx` the search ring, and `search-map-status.tsx` the loading veil and the failed-load report.

- **The pins** ([the four kinds](#the-four-kinds-of-place)) are disk markers with haloed names (`SearchMapPinLabels.tsx`; names from zoom 14). A Premier photo is laid over its marker's white disc by `SearchMapFaces.tsx`, in the markers' own pane one step over that disc, so the tapped pin and the blue dot stay on top; the marker keeps the tap, and a photo that fails leaves the disc. The tapped pin grows and keeps its colour. No pin carries a Google rating.
- **The clear window** (`sight-frame.ts`): from `md` the panel covers the map's left and the city line its top; on a phone nothing covers it. They are measured live, so centring, the load point and "is it on screen" all use the clear part between them.

The key is `NEXT_PUBLIC_GMP_KEY` on the `mesita-web-landing` Vercel project. It is inlined at build time, so a change needs a new build, and its Google Cloud HTTP referrers must allow `mesita.ai/*`. With no key a plain "The map isn't available" shows and the list still loads.

## No Nearby and no Popular

The web has neither: Discover is the map, ranked by the Map row, which starts with the same numbers as the City row the phone's Home reads ([Discovery › Home feed](../discovery/home-feed.md#a-picked-city)).

## No other filters

Beside [the quick filter](#the-four-kinds-of-place), Discover has no family chips, family menu or locate button. A family filter left in `sessionStorage` (`mesita_map_filters_v6`, `lib/use-map-filters.ts`) from an older visit is cleared on load, so Discover always shows every family.

## Home and the Social feed

What sits under `components/guest/home/` is shared parts: the Social rows of a place's Social tab, `LocalDialog`, the card pieces.
