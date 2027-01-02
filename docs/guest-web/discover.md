# Discover

Discover is the guest web's one browsing screen, Mesita Guide, at `/discover` and at one address per city ([A page per city](seo.md#a-page-per-city)): a Google map of Mesita's places first, the list beside it. The map reads `consumer-places-list` and the search field `consumer-places-suggest`.

## Where it lives

`components/guest/search/GuidePage.tsx` draws `SearchClient.tsx` for every address. The hooks beside it hold its parts: `use-guide-city.ts` (the city and its address), `use-catalog-load.ts` (the places, and when the map reloads), `use-search-query.ts` (the field's words and `?q=`), `use-suggest.ts` (Google's answers), `use-clear-window.ts` (below) and `use-phone-sheet.ts`. `src/proxy.ts` sends `/` there with a 307, and `/search`, `/home` and `/home/*` with a 308, each keeping `?q=`. It renders per request.

## The four kinds of place

Two separate facts make four kinds (MESITA-8156). **Premier** is a place that paid to be shown higher. **Partner** is a place that accepts prepayments. `placeKind` in `search-pins.ts` is the one rule the list, the map and the card read. A Partner is a place with a voucher on sale that carries a bonus (`cardOfferBoxes`), and never a Google-only row. Its number is its best voucher's bonus, so every place-level Prepay says "Up to 20%" ("Hasta 20%"), never a flat "+20%": a smaller voucher gives less (Pato, MESITA-8276).

| Kind | On the map | In the list and on the card |
| --- | --- | --- |
| Normal | its round photo in a white ring | no tag |
| Partner | that photo with "+N%" in green under it | the green **Partner** tag |
| Premier | its photo in a pink ring | the pink **Premier** tag |
| Premier + Partner | the pink ring and the "+N%" | both tags |

**The room rule** (`pickPhotoPins`): a place is its photo wherever the photo has room at this zoom, the better ranked place first. A place without room, or with no photo, is a dot (ink, or green for a Partner) until the visitor zooms in. Premier always keeps its disc, with its emoji when it has no photo.

## From `md`: the panel and the clean map

**The cities** are one line across the page, under the header and over both the list and the map (Pato, MESITA-8260): a flag and a name each, sliding sideways, with **All cities** always in sight at its end.

**The panel** is the page's left half under that line, down to the floor, white, with no margin (Pato, MESITA-8197). From its top:

- **The search field**.
- **The filters**, circles in one line that slides.
- **The list**, scrolling.
- **Add a place**, at its foot, to `/add`.

While the visitor types, results replace the filters and the list.

The map is the other half and stays clean: only its places, its ring, the card, Google's mark and, at the foot's right, the zoom buttons, which reload the map.

## Below `md`: the sheet

The map fills the screen under the phone's header. Over its top are the search field with the city button at its right, and the filter chips. The list is **a sheet** over the map's foot:

- Lowered, it shows its handle and the first rows (236px, `--sheet-peek`). The map ends there, so Google's mark stays in sight.
- Raised, it reaches up to the chips, and its list scrolls.
- A tap on the handle or a drag goes between the two; lowered, a drag from anywhere on it. The Tab key raises it when it lands on a row.
- Selecting a place, or going to a city or a Location, lowers it.

While the visitor types, the results cover the screen under the field. A row opens its place at once.

## The filters

`FilterChips.tsx`: **All · Premier · Partners** (Pato, MESITA-8168), then every family with its emoji and name (`lib/place-families.ts`, in English in both languages), in one row that scrolls sideways: chips over a phone's map, circles over their words in the panel, black when on, away while the visitor types.

- One of Premier and Partners, and one family, at a time: a Partner that serves coffee.
- The lit one again lets it go. **All** clears everything, and is lit when nothing is on.
- They filter the list and the map together. The server filters (`kind` and `familyKeys` on `consumer-places-list`) over every place in view, before the cut to the best ones.
- Premier and Partners last until the page is left. A family rides `sessionStorage` (`mesita_map_filters_v6`, `lib/use-map-filters.ts`), so it survives a reload in the same tab.
- An empty answer says so, with **Show all**.

## The list

`SearchListPanel.tsx`: what the view loaded, best first as the server ranked it, one row a place (`SearchListRow.tsx`). While the map is on the city in the address, the page's heading is its first line on a phone; from `md` only screen readers get it.

- **On a phone**: a rounded photo (the family emoji or initials with none), the name (a real link over the whole row), the price signs and kind, whether it is open and until when, and at the right the Premier and Partner tags.
- **From `md`, one row is open and the rest are slim** (Pato, MESITA-8261): the selected place, else the list's first. It has a large photo, a big name, Reserve, Prepay, like and share.
- **A slim row** has the zone after the kind, a Premier seal, and the hours with a Partner's "Prepay · Up to 20%".
- A line with nothing known is not drawn.
- A phone's last row is pink, **Add a place to Mesita Guide**, and opens `/add` (MESITA-8168). An area with no places shows one big pink-tinted card that asks for one (MESITA-7444), never on the first load or an error.

From `md` a click selects the place and shows its card; a second click, or Enter at any time, opens it. With no map, or for a place with no point on it, the first click opens it. The list scrolls only to keep a clicked row in sight. An `ad` row reports its view, and its tap once the place is opened from the row, its card or its pin, to `consumer-premier-ad-record`.

## The card on the map

`MapPlaceCard.tsx`: photo, name, price and kind, open now, tags, a close button, and up to two buttons.

- **Reserve**, black, where the place takes bookings (`isReservable`). It opens the "get the app" pop-up; the web books nothing.
- **Prepay**, green, where the place is a Partner, over a small "Up to 20%" (`PrepayWords.tsx`, the open row's button too). It opens that place's vouchers at app.mesita.ai.
- The photo and the name open the place.

From `md` it sits under its pin, over or beside it when there is no room, always whole inside the clear window (`map-card-spot.ts`), and follows the pin; off the map, it is out of sight. On a phone it sits over the sheet. Close, Escape or a tap on the map closes it, and so does a filter or a reload that takes its place away. **A pin takes two taps**: the first selects it and shows its card, the second opens the place. Nothing is selected until the visitor asks.

## Picking a city

The list is fixed in `lib/cities.ts`: the phone app's 24 cities (MESITA-7137, MESITA-7467) under three continents, no counts. No city in China is listed, because Mesita is blocked there. Each wears its country's flag, drawn in `CountryFlag.tsx` because Windows has no flag emoji.

- **From `md`, the line of cities** (`CityLine.tsx`): all 24, those with places first (Monterrey when the counts are missing), a line under the one the map is in. Each is a real link to its page, in the HTML (MESITA-8167).
- **From `md`, All cities** (`CityMenu.tsx`) is a quick search (MESITA-8194): it opens under the line, over the list and the map, a **City or area** field and every city by continent, Mexico first (MESITA-7403). Typing filters by city or country, accents ignored, then lists the areas Google finds (`isArea`: no address or business). The arrow keys and Enter work; Escape, its X or a click outside closes it.
- **Below `md`, the city modal** (`CitiesModal`), opened by the city button: a pill per continent, then a grid of its cities.

A pick frames the city's circle and loads exactly that circle (MESITA-6912): a city is its centre and a circle that covers it (`radiusKm`, 25 km unless the city names a wider one). The address becomes the city's, in place: Back leaves the Guide, and the map, filter and list stay (MESITA-8167). Once the visitor moves the map, the city marked is the listed one the map's middle is in, else none (a phone's button says "Cities").

A Location or area is framed in Google's box for it, unless its own point sits far off that box's middle, as San Pedro Garza García's does: then each side goes only as far as the nearer one (`locationBox`).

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

- **The pins** ([the four kinds](#the-four-kinds-of-place)) are disk markers with haloed names (`SearchMapPinLabels.tsx`; from zoom 14, and never over another pin). `SearchMapFaces.tsx` lays the photo and a Partner's "Up to 20%" over the marker's white disc, in the markers' own pane one step over it; the marker keeps the tap. A photo that fails leaves the place's emoji or initial. The selected pin wears an ink outline. No pin carries a Google rating.
- **The stack**: the selected pin, the blue you-are-here dot, Premier, Partners, Normal, dots; within a kind, by rank.
- **The search ring** (`SearchMapReticle.tsx`; MESITA-8191): one white ring in the middle of the clear map, 0.9 of its smaller side: what the next load searches; it pulses while loading. A city loads its own.
- **The clear window** (`sight-frame.ts`): what floats over a phone's map is measured live, so the ring, centring, the load point, the card and "is it on screen" all use the clear part.

The key is `NEXT_PUBLIC_GMP_KEY` on the `mesita-web-landing` Vercel project. It is inlined at build time; its HTTP referrers must allow `mesita.ai/*`. With no key, "The map isn't available" shows and the list still loads.

There is no Nearby and no Popular: the Map row ranks it ([Discovery › Home feed](../discovery/home-feed.md#a-picked-city)).
