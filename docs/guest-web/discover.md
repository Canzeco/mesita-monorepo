# Discover

Discover is the guest web's one browsing screen, Mesita Guide, at `/discover` and at one address per city ([A page per city](seo.md#a-page-per-city)): a Google map of Mesita's places first, the list beside it (Pato, MESITA-8176: "quiero que sea un mapa"). The map reads `consumer-places-list`, the search field `consumer-places-suggest` and the Social tab `consumer-activity-list`.

## Where it lives

`components/guest/search/GuidePage.tsx` draws `SearchClient.tsx` for every address. The hooks beside it hold its parts: `use-guide-city.ts` (the city and its address), `use-catalog-load.ts` (the places, and when the map reloads), `use-search-query.ts` (the field's words and `?q=`), `use-suggest.ts` (Google's answers), `use-clear-window.ts` (below) and `use-phone-sheet.ts`. `src/proxy.ts` sends `/` there with a 307, and `/search`, `/home` and `/home/*` with a 308, each keeping `?q=`. The browser tab reads "Mesita Guide · Mesita", or the city's title. The page renders per request (`force-dynamic`).

## The four kinds of place

Two separate facts make four kinds (MESITA-8156). **Premier** is a place that paid to be shown higher. **Partner** is a place that accepts prepayments. `placeKind` in `search-pins.ts` is the one rule the list, the map and the card read. A Partner is a place with a voucher on sale that carries a bonus (`cardOfferBoxes`), and never a Google-only row. Its number is always its own best bonus, never a fixed 20.

| Kind | On the map | In the list and on the card |
| --- | --- | --- |
| Normal | its round photo in a white ring | no tag |
| Partner | that photo with "+N%" in green under it | the green **Partner** tag |
| Premier | its photo in a pink ring | the pink **Premier** tag |
| Premier + Partner | the pink ring and the "+N%" | both tags |

**The room rule** (`pickPhotoPins`): a place is its photo wherever the photo has room at this zoom, the better ranked place first. A place without room, or with no photo, is a dot (ink, or green for a Partner) until the visitor zooms in. Premier always keeps its disc, with its emoji when it has no photo.

## From `md`: the panel and the map's top

**The panel** fills the page's left from the header to the floor, white, with no margin (Pato, MESITA-8193): 344px wide, 400 from `lg`. From its top: the city as its title, which opens the city menu (`CityMenu.tsx`); the search field ("Search places in {city}"; **Memo** is hidden, MESITA-7217); **Places | Social**, underlined; the list or the Social feed, which scrolls; and **Add a place** at its foot, to `/add`.

The map starts at the panel's edge, so Google's mark stays in sight. Over its top is one row of **filter chips** that scrolls sideways, then the two zoom buttons, which reload the map.

## Below `md`: the sheet

The map fills the screen under the phone's header. Over its top are the search field with the city button at its right, and the filter chips. The list is **a sheet** over the map's foot:

- Lowered, it shows its handle, **Places | Social** and the first rows (236px, `--sheet-peek`). The map ends there, so Google's mark stays in sight.
- Raised, it reaches up to the chips, and its list scrolls.
- A tap on the handle or a drag goes between the two; lowered, a drag from anywhere on it. The Tab key raises it when it lands on a row.
- Selecting a place, or going to a city or a Location, lowers it, so a card never sits over a raised sheet.

While the visitor types, the results cover the screen under the field. A row opens its place at once.

## The filters

`FilterChips.tsx`: **All · Premier · Partners** (Pato, MESITA-8168), then every family with its emoji and name (`lib/place-families.ts`, in English in both languages).

- One of Premier and Partners, and one family, at a time: a Partner that serves coffee.
- The lit chip again lets it go. **All** clears everything, and is lit when nothing is on.
- They filter the list and the map together, so the Social tab hides them. The server filters (`kind` and `familyKeys` on `consumer-places-list`) over every place in view, before the cut to the best ones.
- All three of the first show even while no place is one.
- Premier and Partners last until the page is left. A family rides `sessionStorage` (`mesita_map_filters_v6`, `lib/use-map-filters.ts`), so it survives a reload in the same tab.
- An empty answer says so, with **Show all**.

## The list

`SearchListPanel.tsx`: what the view loaded, best first as the server ranked it, one row a place (`SearchListRow.tsx`), at least 80px tall. While the map is on the city in the address, the page's heading is its first line on a phone; from `md` only screen readers get it.

- A 56px rounded photo, 64px from `md` (the family emoji or initials with none), the name (a real link over the whole row), the price signs and kind, whether it is open now, and at the right the Premier and Partner tags, one over the other. A line with nothing known is not drawn. No buttons.
- A phone's last row is pink, **Add a place to Mesita Guide**, and opens `/add` (MESITA-8168). An area with no places shows one big pink-tinted card that asks for one (MESITA-7444), never on the first load or an error.

From `md` a click selects the place and shows its card; a second click, or Enter at any time, opens it. With no map, or for a place with no point on it, the first click opens it. The selected row is outlined, and the list never scrolls by itself. An `ad` row reports its view, and its tap once the place is opened from the row, its card or its pin, to `consumer-premier-ad-record`.

## The card on the map

`MapPlaceCard.tsx`: photo, name, price and kind, open now, tags, a close button, and up to two buttons.

- **Reserve**, black, where the place takes bookings (`isReservable`). It opens the "get the app" pop-up; the web books nothing.
- **Prepay**, green, where the place is a Partner, with its own bonus as a small white tag ("+20%"). It opens that place's vouchers at app.mesita.ai.
- The photo and the name open the place.

From `md` it sits under its pin, over it when there is no room, beside it in a short window, always whole inside the clear window (`map-card-spot.ts`), and follows the pin as the map moves; while the pin is off the map it is out of sight. On a phone it sits over the sheet. Close, Escape or a tap on the map closes it, and so does a filter or a reload that takes its place away. **A pin takes two taps**: the first selects it and shows its card, the second opens the place. Nothing is selected until the visitor asks.

## Social

`SocialFeed.tsx` lists who liked or opened which place, nearest the map's centre first, as the server sends it to a visitor with no account: "Guest", an age on their sex's colour, and the day. Never a person's photo, name or handle. It reads when the tab opens and when the map loads elsewhere, with no Realtime. **Try again** and **Show more** work as on a place's own Social tab ([The place page](place.md)).

## Picking a city

The list is fixed in `lib/cities.ts`: the phone app's 24 cities (MESITA-7137, MESITA-7467) under three continents, no counts. No city in China is listed, because Mesita is blocked there. Both pickers mark the city the map is in, bold with a check.

- **From `md`, the panel's title** names the current city and drops a list (MESITA-7380): a find field, by city or country, accents ignored; then every city by continent, Mexico first (MESITA-7403). Inside a country, cities with places come first (MESITA-8167). The arrow keys and Enter work from the field; Escape or a click outside closes it. Every city is a real link to its page, in the HTML even while the list is closed.
- **Below `md`, the city modal** (`CitiesModal`), opened by the city button: a pill per continent, then a grid of its cities.

A pick frames the city's circle and loads exactly that circle (MESITA-6912): a city is its centre and a circle that covers it (`radiusKm`, 25 km unless the city names a wider one). So the Map row ranks the whole city whatever the screen's shape. The address becomes the city's, in place: Back leaves the Guide, and the map, filter and list stay (MESITA-8167). The field and the pill name the city; once the visitor moves the map, they name the listed city the map's middle is in, else "Cities".

## Where the map opens

On the city in the address. On plain `/discover`, at the city stored on the device by an earlier visit (`localStorage` `mesita:guest-location`, `lib/active-location.ts`), else on Monterrey; a city opens as its whole circle. The web never asks for the device's location by itself and offers no Current location or Locate button. A device that still holds "here" from an older visit is asked once per load, unless this tab already got no answer (`sessionStorage` `mesita:no-fix`).

## The one read

`consumer-places-list` (`components/guest/search/catalog-api.ts`) with `{ google: true, familyKeys, lat, lng, bounds, kind? }`: the centre of the clear part of the map and its visible bounds. The answer is the best places in view, capped by the operator, plus small **dots** for the next ranked ones, never a card. Google-only rows (`g:` ids) are dropped. Insecure photo addresses are stripped. A failed load says so, with Try again. How the server ranks the map is [Map](../map/README.md).

- **The first load never waits on the map** (MESITA-7451): an opening city loads at once, renewing the list the page brought without a flicker or an error; else the map's first rest, 1.2s after its bounds, or 3s.
- **The map reloads when it comes to rest**, at most once per idle interval and only after a big enough move (both server tunables). Only the visitor's own moves reload.
- **The camera never teleports.** It moves only on an explicit ask: a city pick, a picked search result or Location, or a selected place that is out of sight.

## Typing

The field finds any place, on Mesita or not, and any address, as the phone's Search bar does: [Discover's search bar](search-bar.md).

## The map and its pins

The Maps JavaScript API through `@vis.gl/react-google-maps`, with raster markers and JSON styles (no `mapId`, no Places library). Each map load is billed by Google.

- **The pins** ([the four kinds](#the-four-kinds-of-place)) are disk markers with haloed names (`SearchMapPinLabels.tsx`; from zoom 14, and never over another pin). `SearchMapFaces.tsx` lays the photo and the bonus over the marker's white disc, in the markers' own pane one step over it; the marker keeps the tap. A photo that fails leaves the place's emoji or initial. The selected pin wears an ink outline. No pin carries a Google rating.
- **The stack**: the selected pin, the blue you-are-here dot, Premier, Partners, Normal, dots; within a kind, by rank.
- **The search ring** (`SearchMapReticle.tsx`; MESITA-8191): one white ring in the middle of the clear map, 0.9 of its smaller side: what the next load searches; it pulses while loading. A city loads its own.
- **The clear window** (`sight-frame.ts`): what floats over the map's top is measured live, so the ring, centring, the load point, the card and "is it on screen" all use the clear part.

The key is `NEXT_PUBLIC_GMP_KEY` on the `mesita-web-landing` Vercel project. It is inlined at build time, so a change needs a new build, and its Google Cloud HTTP referrers must allow `mesita.ai/*`. With no key, "The map isn't available" shows and the list still loads.

The web has no Nearby and no Popular: Discover is the map, ranked by the Map row ([Discovery › Home feed](../discovery/home-feed.md#a-picked-city)).
