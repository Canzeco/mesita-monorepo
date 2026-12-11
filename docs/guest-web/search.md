# C1.2 Search on the web

**Discover** (MESITA-6683, Pato 2026-12-11: "fuck home view. lets just use merge of home and search. call it Discover"): this screen is the guest web's one browsing page, at `/`. `proxy.ts` rewrites `/` to this page, so it draws inside the guest layout and a place still opens as the panel over the map; `/search` and the old Home addresses (`/home`, `/home/*`) answer 308 to `/`, keeping `?q=`. The menus name it Discover, with a compass, and so does the browser tab ("Discover · Mesita", `guest.title.discover`, MESITA-6685).

The map and its results, in `apps/web-landing`, behind `GUEST_WEB`. It is cut to what a visitor with no account can do. The phone (`apps/mobile`) wins on the look.

`src/app/(guest)/search/page.tsx` draws `components/guest/search/SearchClient`.

## From `md`: map, then the places column

MESITA-6690 (the design canvas's board A4, Pato 2026-12-11). The map sits between the side menu and a places column at the right (`clamp(340px, 36%, 480px)`, light grey `#fafafa`, a hairline at its left). Over the map's top float the search field ("Search places in <city>") and, under it, **the city menu** (`CityChips` in `SearchCities.tsx`, MESITA-6711, Pato: "you select the CITY, not country … then the lateral menu of all cities in the world"): one white pill, the city's coloured icon (a rounded square in its country's colour holding the flag), its name and a chevron. A tap swaps the places column for the **cities column** (`CitiesColumn`, MESITA-6717, Pato: "like the bar to list places but for countries … always show all the countries"): no overlay, no tabs; a title and a close, then every country of every continent as a white card, a heading (the coloured icon, the country, its continent) over its cities as rows; the city the map is in bold with a check. A pick flies the map there and brings the places back; the pill again or Escape closes it. It replaced the city chips (MESITA-6690) and the country select (MESITA-6706). There is no carousel from `md`.

**The places column** (`SearchListPanel`): the count line, "**48 places** on the map" (what the view loaded, never a total), then the places as white cards 16px apart (`SearchListRow`, MESITA-6711, Pato: "current place looks like shit. perhaps display more relevant info"): on top up to three photos, 180px tall, the first twice as wide; then the name, the grey line `kind · $ · ★ 4.7 (8.9K)` (no distance), the area and price range ("Distrito Tec · MX$200–300"), Open green or Closed red with the hour, the place's pitch (two lines at most), then the two buttons, 44px, Discounts naming its bonus ("Discounts +20%"). Nothing is selected until a pin or card is tapped; the selected place's card wears an ink ring and scrolls into view. A card's photos, name or lines select the place and open it.

**The two buttons** (`SearchRowButtons`, every card on every width, MESITA-6690; MESITA-6706, Pato: "don't use button to save not even to share, just Reserve (red) Discounts (Green)"): Reserve · Discounts side by side, no Like or Share. Reserve is red when the place takes reservations, Discounts green while it sells credits (Home's rules, `listCardReservable`, `cardOfferBoxes`); each opens the app modal naming the place ("Reserve at <place> in the app", "Discounts at <place> are in the app"; `AppDialogs`, kinds `reserve` and `discounts`). A place that does not offer one shows it grey with a lock, not clickable (Pato: "if blocked, its blocked because it doesn't offer").

## Below `md`: the map and the carousel

MESITA-6686 (Pato 2026-12-11: "It must only have Searchbar. Location to transport to city (map) MAP VIEW Carrousel below"). The map is the whole page above the bottom bar. Over the map's top floats one row (`SearchHeader`): the search field ("Search places…"), then the city button. Over its foot floats the place carousel. There are no family chips, no Menu, no locate button and no Ask AI. A family filter left in `sessionStorage` from before is cleared on load, so Discover shows every place.

**The city button** (`SearchCities`, `lib/cities.ts`, below `md`) is a dark pill, the bar's height, naming the same city as the bar. It opens the city modal (MESITA-6681, Pato: "it must be a pop up modal"): 720px wide, centred over a dimmed window, a click outside or Escape closes it: a tab per continent (North America, South America, Europe, Africa, Asia; the tabs scroll sideways when they do not fit), then that continent's cities in one grid, no country headings (MESITA-6705, Pato: "the color already tells you"): each city its country's flag filling a circle (the system's flag emoji, clipped) and its name, the chosen one bold with a check. South America lists its ten largest cities: São Paulo, Rio de Janeiro, Belo Horizonte, Brasília, Buenos Aires, Lima, Bogotá, Medellín, Santiago and Montevideo. The list takes the room the window leaves and scrolls with a scrollbar that always shows. There are no counts, and nothing asks the backend. No city in China is listed, because Mesita is blocked there. A pick centres the camera on the city at zoom 11, loads that area, and the box names the city until the guest moves the map.

**The carousel card** is the phone's map card: photo beside info, every card 164px tall, the carousel capped to a phone's width (30rem) and centred. Its info: the name, a grey line `kind · $ · ★ 4.7 (8.9K)` (no distance), Open in green "· until 03:30" or Closed in red "· opens 13:00", and the same four buttons as the places column. The carousel starts at the first place, and its neighbours peek at both edges. An empty area shows the Add card alone; its tap opens Add a place. One place shows no ‹ 1/1 › counter. A card in an ad slot reports its impression and tap to `consumer-premier-ad-record`.

**Selection below `md`.** The carousel's centre card is the selected place; a pin tap selects its place and scrolls the carousel to it. A card opens its place as the modal over the map ([C1](place.md)).

**The pins.** Dots on every width (MESITA-6706, Pato: "pon con puntos Ubicacion actual y con puntos de otro color los lugares"): each place a coloured disk marker with a haloed name, the guest's own location a blue dot (`#007aff`) once the browser shares it. `SearchMapRatingPins` (the "★ 4.6" pills) stays in the code, unused (`pinLook="rating"`).

**The sight has sides** (`sight-frame.ts`): the bar row (from `md` the city chips) and, below `md`, the carousel cover the map's top and bottom, measured live, so the ring, the fetch point, a camera centre and "is it on screen" use the clear window between them.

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
