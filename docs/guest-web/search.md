# C1.2 Search on the web

**Discover** (MESITA-6683, Pato 2026-12-11: "fuck home view. lets just use merge of home and search. call it Discover"): this screen is the guest web's one browsing page, at `/`. `proxy.ts` rewrites `/` to this page, so it draws inside the guest layout and a place still opens as the panel over the map; `/search` and the old Home addresses (`/home`, `/home/*`) answer 308 to `/`, keeping `?q=`. The menus name it Discover, with a compass, and so does the browser tab ("Discover · Mesita", `guest.title.discover`, MESITA-6685).

The map and its results, in `apps/web-landing`, behind `GUEST_WEB`. It is cut to what a visitor with no account can do. The phone (`apps/mobile`) wins on the look.

`src/app/(guest)/search/page.tsx` draws `components/guest/search/SearchClient`.

## From `md`: a list column and the map

Under the top bar, a list column with a hairline at its right, then the map filling the rest. The column is 390px from `lg`; on a tablet it is 280 to 340px, so the map keeps room. Nothing floats over the map but the city picker.

The list column, top to bottom:

- **The bar.** A soft grey field reading "Search places in <city>" (the picked city, else the active one, else Monterrey). It is the search field only: no locate and no Ask AI from `md`.
- **The chips.** White pills, the picked one ink: Menu (red while a family is picked), All, then the families, with no pictures.
- **The count line.** "**48 places** on the map" counts the places this view loaded, never a total.
- **The rows** (`SearchListPanel`, `SearchListRow`), the phone app's place items:
  - a photo, the name, a grey line `kind · $ · ★ 4.7 (8.9K)` (each part only when the place has it; no distance, the map says where: `searchFactLine`);
  - a third line, Open in green "· until 03:30" or Closed in red "· opens 13:00", left out when the hours are unknown (`placeFactLine` / `PlaceOpenLine` in `home/place-facts.tsx`). Open and Closed stay English.
  - **Four buttons** (`SearchRowButtons`), two rows of two: Like · Share, then Reserve (red) · the green credits button, whose word is Home's `home.card.discounts`. Like, Reserve and the credits button open `/app`; Reserve and the credits button wear the phone mark (Like lost it, MESITA-6665). Share sends `https://mesita.ai/place/<slug>`.
  - The buttons follow Home's rules (`listCardReservable`, `cardOfferBoxes`), but where Home's card leaves a button out, a Search row draws it grey and not clickable, never hidden. A greyed button wears a small lock before its word, on Home's cards too (MESITA-6665).
  - The photo, name and facts are the row's one link. The buttons never select or open the place.
- An area with no places says so in one muted line.
- **Scrolling the rows down hides the chips** (MESITA-6687, after the phone's MESITA-6684): the chips fold away while the rows go down and the bar stays; a scroll back up, the top, or a search brings them back.

**Selection.** Nothing is selected until the guest taps a pin or a row. The selected pin's row is filled grey and scrolls into view. A row click selects its place and opens it, as the centred modal over the map ([C1](place.md)).

**The pins** (`SearchMapRatingPins`) are white pills reading "★ 4.6". The selected place is an ink pill with its name, on top, at every zoom. Below zoom 14 the others are small white dots. A place with no rating shows its name. Premier wears an amber ring.

**The cities shortcut** (`SearchCities`, `lib/cities.ts`) sits at the map's top left: a dark pill naming the same city as the bar. It opens the city modal (MESITA-6681, Pato: "it must be a pop up modal"): 720px wide, centred over a dimmed window, a click outside or Escape closes it: a tab per continent, each country a small grey heading with its colour dot over three columns of cities, each its icon in a circle of the country's colour and its name, the chosen one bold with a check (MESITA-6670 kept the icons). There are no counts, and nothing asks the backend. No city in China is listed, because Mesita is blocked there. A pick centres the camera on the city at zoom 11, loads that area, and the box names the city until the guest moves the map.

There is no draggable column edge and no pinned "Add it" card: Add a place is in the top bar.

## On a phone

The map is the whole page above the bottom bar. The bar and chips float on it and the card rail sits at its foot. The bar keeps "Search places…", the locate button and Ask AI, which opens `/app`. There is no city button. The pins are disk markers with haloed names.

**The rail card** is the phone's map card: photo beside info, every card 164px tall, capped to a phone's width. Its info is the list row's: the name, the grey line with no distance, Open or Closed with the hour, and the same four buttons. The rail starts at the first place, and its neighbours peek at both edges. An empty area shows the Add card alone (the list column does too, from `md`); its tap opens Add a place ([C1.1](home.md)). One place shows no ‹ 1/1 › counter. A card in an ad slot reports its impression and tap to `consumer-premier-ad-record`, as Home does.

**The sight has sides** (`sight-frame.ts`): on a phone the chip band and the rail cover the map's top and bottom, measured live. From `md` nothing covers the map, so the ring, the fetch point, a camera centre and "is it on screen" use the whole map.

## The one read

`consumer-places-list` (`components/guest/search/catalog-api.ts`), with `{ google: true, familyKeys, lat, lng, bounds }`. It makes no Google call. Google-only rows (`g:` ids) are dropped, as on the phone. The operator caps the answer, so the map shows what came back for the view and says nothing about totals.

The map reloads when it comes to rest (`reloadIdleSec`, `reloadMinViewportPct`). The camera never teleports. A pin takes three taps: select, fly, open.

## Typing and filtering

- **Typing filters the loaded places.** The bar matches the typed text against the names of the places the last load brought, ignoring accents and case (`name-filter.ts`). Nothing leaves the browser. `consumer-places-suggest`, a paid Google call the gate keeps quiet, is never called from Search. No match reads "No places by that name on this map".
- **The address carries the words.** `/search?q=<words>` (what Home's wide bar sends) opens with the words in the field and the places filtered by them, exactly as if typed. As the field changes, `q` follows it in place (`history.replaceState`, so Back still leaves Search), and a cleared field drops it. Search opened with `q` takes the keyboard, the caret after the words, so typing begun on Home carries on here with nothing lost; a longer `q` pushed while it loads replaces the words. A bare `/search` leaves focus alone.
- **The family filter** is Home's: All, then one family, from the chips or the Menu (Home's Categories modal). It is kept for the tab in `sessionStorage` (`lib/use-map-filters.ts`).

## The map

The Maps JavaScript API through `@vis.gl/react-google-maps`: raster markers and JSON styles, no `mapId`, no Places library. It opens at Distrito Tec or the visitor's chosen city.

The key is `NEXT_PUBLIC_GMP_KEY` on the **mesita-web-landing** Vercel project. It is inlined at build time, so a change needs a redeploy, and its Google Cloud HTTP referrers must allow `mesita.ai/*`. With no key the page shows a plain fallback, its "The map isn't available" line in the middle of the wash, clear of a phone's card rail, and the list still loads. Each map load is a billed Google Dynamic Maps load.

## The switch off

`proxy.ts` answers `/search` with the "Open Mesita" page.
