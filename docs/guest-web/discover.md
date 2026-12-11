# Discover

Discover is the guest web's one browsing screen, at `/`: a Google map of Mesita's places, a search field that filters the places the map loaded, a way to jump to a city, and the places as cards. From tablet width up the cards sit in a column beside the map; on a phone they are a carousel floating over the map's foot. A card's buttons ask for the app, except Share. Tapping a card opens the place as a modal over the map. It reads one Edge Function, `consumer-places-list`, and makes no Google call of its own beyond the map itself.

## Where it lives

`src/proxy.ts` rewrites `/` to `src/app/(guest)/search/page.tsx`, which draws `components/guest/search/SearchClient.tsx`. `/search`, `/home` and `/home/*` answer 308 to `/`, keeping `?q=`. The browser tab reads "Discover · Mesita" (`guest.title.discover`) and the canonical address is `/`. The page renders per request (`force-dynamic`).

## From `md`: map and places column

The map fills the space between the side menu and a **places column** at the right (`clamp(340px, 36%, 480px)` wide, light grey `#fafafa`, a hairline at its left).

Over the map's top float:

- **The search field**, white, 48px tall, reading "Search places in {city}".
- **The city chips** (`CityChips` in `SearchCities.tsx`), one row that scrolls sideways: every city of `lib/cities.ts`, Monterrey first, then Mexico's other cities, then the rest. Each is a white pill with the city's icon on its country's colour; the city the map is in is ink. A tap flies the map there. The last pill, **All cities**, opens the city modal.

**The places column** (`SearchListPanel.tsx`) opens with a count line, "**48 places** on the map": what the view loaded, never a total. Then one white card per place, 16px apart (`SearchListRow.tsx`):

- the photo fills the card's left side (5 parts of 11), top to bottom; a place with no photo shows its family emoji or initials;
- the right side holds the name (bold, up to two lines), a grey line `kind · $ · ★ 4.7 (8.9K)` with no distance (the map already says where), **Open** in green or **Closed** in red with the hour, and the four buttons.

Nothing is selected until a pin or a card is tapped. The selected place's card wears an ink ring and scrolls into view. A card's photo, name or facts select the place and open it. While a load runs the cards fade; the first load shows grey placeholders of the same shape. An area with nothing reads one muted line.

## Below `md`: the map and the carousel

The map is the whole page above the bottom bar. Over its top floats one row (`SearchHeader.tsx`): the search field ("Search places…") and **the city button**, a dark pill naming the city, which opens the city modal. Over its foot floats **the carousel** (`search-catalog-overlays.tsx`, `SearchRailCard.tsx`): one card per page, capped to a phone's width (30rem) and centred, its neighbours peeking at both edges. Each card is 164px tall: the photo beside the name, the grey line (no distance), Open or Closed with the hour ("· until 03:30", "· opens 13:00"), and the same four buttons. A Premier place's card wears the Promoted pill and reports its view and tap to `consumer-premier-ad-record`.

- The carousel's centred card is the selected place; scrolling to a card rings its pin without moving the map. A pin tap selects its place and scrolls the carousel to it.
- An area with no places shows the **Add card** alone; its tap opens Add a place ([Add a place](add-a-place.md)). One place shows no ‹ 1/1 › counter.
- While the search field has focus or a query, the carousel hides.

## The four buttons

`SearchRowButtons.tsx`, the same on every card at every width: Like · Share over Reserve · Discounts, two by two, 12px words so a locked "Descuentos" still fits.

- **Share** works on the web: the system share sheet, else the link `https://mesita.ai/place/<slug>` copied ("Copied" for a moment).
- **Like**, grey, opens the Get the app modal: liking needs an account.
- **Reserve** is red when the place takes reservations: `reservations_enabled` is true and it has a phone number (`listCardReservable`). It opens the Reserve modal naming the place.
- **Discounts** is green while the place sells a voucher with a bonus (`cardOfferBoxes`, the phone's rule). It opens the Discounts modal naming the place. Its word is the visitor's language (Discounts, Descuentos, Descontos); Reserve stays English.
- A place that does not offer one shows that button grey with a lock, not clickable, never hidden, so the four always sit in the same place. A Google-only place offers neither.

The modals are described in [The frame](frame.md#the-app-modals). Buying credits happens only in the phone app ([Vouchers](../vouchers/README.md)).

## The city modal

`CitiesModal` in `SearchCities.tsx`, opened by All cities (wide) or the city button (phone): 720px wide, centred over a dimmed window; a click outside or Escape closes it. A tab per continent (North America, Europe, Africa, Asia); under it each country is a small grey heading with its colour dot over a grid of cities, each its icon in a circle of the country's colour; the chosen city is bold with a check. The list is fixed in `lib/cities.ts` (46 cities, no counts, nothing asked of the backend). No city in China is listed, because Mesita is blocked there.

A pick, from the modal or a chip, centres the map on the city at zoom 11 and loads that area. The field and the button then name the city until the visitor moves the map. A pick is not saved on the device.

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

The Maps JavaScript API through `@vis.gl/react-google-maps`, with raster markers and JSON styles (no `mapId`, no Places library). Each map load is a billed Google Dynamic Maps load.

- **From `md`** (`SearchMapRatingPins.tsx`) the pins are white pills reading "★ 4.6"; the selected place is an ink pill with its name, on top. Below zoom 14 the others shrink to small white dots. A place with no rating shows its name. A Premier place wears an amber ring.
- **Below `md`** the pins are disk markers with haloed names.
- **The clear window** (`sight-frame.ts`): the field and chips at the top, and the carousel at the foot on a phone, cover parts of the map. They are measured live, so centring, the load point and "is it on screen" all use the clear part between them.

The key is `NEXT_PUBLIC_GMP_KEY` on the `mesita-web-landing` Vercel project. It is inlined at build time, so a change needs a new build, and its Google Cloud HTTP referrers must allow `mesita.ai/*`. With no key the page shows a plain "The map isn't available" fallback and the cards still load from Distrito Tec or the stored city.

## No filters

Discover has no family chips, no Menu, no locate button and no Ask AI. A family filter left in `sessionStorage` (`mesita_map_filters_v6`, `lib/use-map-filters.ts`) from an older visit is cleared on load, so Discover always shows every family.

## Home and the Social feed

Home (the card grid at `/home/nearby` and `/home/popular`) and the Social feed (`/home/social`) merged into Discover on 2026-12-11 (MESITA-6683); their addresses redirect to `/`. Their components under `components/guest/home/` remain because the card grid still draws behind a pasted place address ([A place on the web](place.md#behind-a-pasted-address)) and the Social rows draw a place's Social tab.
