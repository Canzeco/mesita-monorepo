# C1.2 Search on the web

**Discover** (MESITA-6683, Pato 2026-12-11: "fuck home view. lets just use merge of home and search. call it Discover"): this screen is the guest web's one browsing page, at `/`. `proxy.ts` rewrites `/` to this page, so it draws inside the guest layout and a place still opens as the panel over the map; `/search` and the old Home addresses (`/home`, `/home/*`) answer 308 to `/`, keeping `?q=`. The menus name it Discover, with a compass, and so does the browser tab ("Discover · Mesita", `guest.title.discover`, MESITA-6685).

The map and its results, in `apps/web-landing`, behind `GUEST_WEB`. It is cut to what a visitor with no account can do. The phone (`apps/mobile`) wins on the look.

`src/app/(guest)/search/page.tsx` draws `components/guest/search/SearchClient`.

## One layout on every width

MESITA-6686 (Pato 2026-12-11: "It must only have Searchbar. Location to transport to city (map) MAP VIEW Carrousel below"). The map is the whole page beside the side menu (from `md`) or above the bottom bar (below `md`). Over the map's top floats one row (`SearchHeader`): the search field ("Search places in <city>" from `md`, "Search places…" below), then the city button. Over its foot floats the place carousel. There are no family chips, no Menu, no locate button, no Ask AI and no list column (they were the MESITA-6571 board's). A family filter left in `sessionStorage` from before is cleared on load, so Discover shows every place.

**The city button** (`SearchCities`, `lib/cities.ts`) is a dark pill, the bar's height, naming the same city as the bar. It opens the city modal (MESITA-6681, Pato: "it must be a pop up modal"): 720px wide, centred over a dimmed window, a click outside or Escape closes it: a tab per continent, each country a small grey heading with its colour dot over three columns of cities, each its icon in a circle of the country's colour and its name, the chosen one bold with a check (MESITA-6670 kept the icons). There are no counts, and nothing asks the backend. No city in China is listed, because Mesita is blocked there. A pick centres the camera on the city at zoom 11, loads that area, and the box names the city until the guest moves the map.

**The carousel card** is the phone's map card: photo beside info, every card 164px tall, the carousel capped to a phone's width (30rem) and centred. Its info: the name, a grey line `kind · $ · ★ 4.7 (8.9K)` (no distance), Open in green "· until 03:30" or Closed in red "· opens 13:00", and four buttons, Like · Share, then Reserve · Discounts (`home.card.discounts`). Like, Reserve and Discounts open `/app`; a button the place cannot offer is grey with a small lock, never hidden. The carousel starts at the first place, and its neighbours peek at both edges. An empty area shows the Add card alone; its tap opens Add a place. One place shows no ‹ 1/1 › counter. A card in an ad slot reports its impression and tap to `consumer-premier-ad-record`.

**Selection.** The carousel's centre card is the selected place on every width; a pin tap selects its place and scrolls the carousel to it. A card opens its place as the modal over the map ([C1](place.md)).

**The pins.** From `md` (`SearchMapRatingPins`) white pills reading "★ 4.6", the selected place an ink pill with its name, on top, at every zoom; below zoom 14 the others are small white dots. A place with no rating shows its name. Premier wears an amber ring. Below `md` the pins are disk markers with haloed names.

**The sight has sides** (`sight-frame.ts`): the bar row and the carousel cover the map's top and bottom, measured live, so the ring, the fetch point, a camera centre and "is it on screen" use the clear window between them.

## The one read

`consumer-places-list` (`components/guest/search/catalog-api.ts`), with `{ google: true, familyKeys, lat, lng, bounds }`. It makes no Google call. Google-only rows (`g:` ids) are dropped, as on the phone. The operator caps the answer, so the map shows what came back for the view and says nothing about totals.

The map reloads when it comes to rest (`reloadIdleSec`, `reloadMinViewportPct`). The camera never teleports. A pin takes three taps: select, fly, open.

## Typing and filtering

- **Typing filters the loaded places.** The bar matches the typed text against the names of the places the last load brought, ignoring accents and case (`name-filter.ts`). Nothing leaves the browser. `consumer-places-suggest`, a paid Google call the gate keeps quiet, is never called from Search. No match reads "No places by that name on this map".
- **The address carries the words.** `/search?q=<words>` (what Home's wide bar sends) opens with the words in the field and the places filtered by them, exactly as if typed. As the field changes, `q` follows it in place (`history.replaceState`, so Back still leaves Search), and a cleared field drops it. Search opened with `q` takes the keyboard, the caret after the words, so typing begun on Home carries on here with nothing lost; a longer `q` pushed while it loads replaces the words. A bare `/search` leaves focus alone.
- **No family filter** since MESITA-6686: the chips and the Menu are gone, and `lib/use-map-filters.ts` is cleared on load.

## The map

The Maps JavaScript API through `@vis.gl/react-google-maps`: raster markers and JSON styles, no `mapId`, no Places library. It opens at Distrito Tec or the visitor's chosen city.

The key is `NEXT_PUBLIC_GMP_KEY` on the **mesita-web-landing** Vercel project. It is inlined at build time, so a change needs a redeploy, and its Google Cloud HTTP referrers must allow `mesita.ai/*`. With no key the page shows a plain fallback, its "The map isn't available" line in the middle of the wash, clear of a phone's card rail, and the carousel still loads. Each map load is a billed Google Dynamic Maps load.

## The switch off

`proxy.ts` answers `/search` with the "Open Mesita" page.
