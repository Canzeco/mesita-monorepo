# C1.1 Home on the web

Home is the phone app's Home in the guest frame of `apps/web-landing`, behind `GUEST_WEB` like every guest page ([C. The landing](landing.md)).

## Addresses

`/` and `/home/nearby` open on Nearby, `/home/popular` on Popular, `/home/social` on Social ([C1.4](landing-social.md)). A tap on Nearby or Popular swaps the address in place (`history.replaceState`), and `?row=<family>` opens one family. `/` is drawn by `app/page.tsx`; the lenses live in `app/(guest)/home/`. `routes.ts` lights the Home tab on every lens.

## The screen

`src/components/guest/home/` keeps the phone's data and actions with two layouts. Each place renders both cards and CSS shows one. The loading frame (`HomeLoadingFrame`, `RowFallback`) has the same two looks, so nothing moves when the places land.

- **From `md`:** a card grid, no map. One top bar (`HomeTopBar`): the Nearby · Popular · Social switch, a segmented control, at the left and the city box at the right. Then a row of family chips, text only: a Menu chip, All, then the families. The chosen chip is ink. Menu opens every family as wrapping chips. Then the cards. From `lg` the spacing and the control sizes tighten to the design board's; a tablet (`md` to `lg`) keeps slightly larger ones.
- **Below `md`:** it copies the phone app. The header is the wordmark with the city box at the right, then the app's lens bar (three equal boxes with their pictures, the chosen one ink), the round family pictures with their names, and one column of `PhoneRowCard` rows (the photo square left, the facts and buttons right).
- Touch pull-to-reload works. There is no wheel reload on a computer.

## The grid

`ROW_LIST` in `place-grid-classes.ts`: on a tablet as many columns of 260px or more as the centre fits, from `xl` (1280px) exactly four equal columns at every wider window. The grid flows dense from `md`, so a lone column at a row's end takes the next card and leaves no hole.

## The card

`PlaceRowCard`, from `md`: no border, fill or shadow.

- The photo is 16:10 with rounded corners. A Premier place wears a white **Promoted** pill at the top left. A white circle with a heart sits at the top right.
- The name, bold on one line, then two grey lines from the same formatter as Search's rows (`PlaceGridFacts` on `placeFactLine` and `PlaceOpenLine`): "Taco restaurant · $ · ★ 4.7 (8.9K) · 2.3 km", then **Open** in green or **Closed** in red and the hour.
- The like bar, when someone liked the place.
- The buttons: **Reserve** (red) and **Discounts** (green). One alone fills the row; with neither there is no row. There is no Share on the card: the place's modal keeps it.
- The heart, Reserve and Discounts open `/app`. The photo and the facts open `/place/<slug>`.
- Search's rows and the phone row keep the gold Premier pill and smaller buttons (`PremierPill` and `PlaceBannerRow` defaults).

**One place in the answer** (one card and no more to load): the card draws wide, the photo beside the facts once the centre is 640px wide, with a larger name and the same heart on the photo.

## The Your place · Referrals pair

`HomeBanner` draws two tiles side by side: white words, a white round icon at the bottom right, no price.

- **Your place** (ink; "Run a restaurant or bar?", "Add it or upgrade it") opens Add a place (`components/guest/add/AddPlaceDialog`): sign in with the phone code if needed, find the place, open it free if Mesita has it, else pay the server's price on Stripe Checkout. Back from Stripe (`?place_create=<row>`) the dialog waits and opens the new place.
- **Earn 50%** (pink; "Know local restaurants that aren't on Mesita?") opens `/app`. Referrals live in the app's Me; the guest web has none.
- The copy is the phone's `home.banner` ([Home, Search and cards](mobile-app-home-search-cards.md)).

**Where it sits** (`home-pairs.ts`): after the 12th place, then after every 24th from there (36, 60, …), and once more closing the list when no more will load, unless a pair already sits within its last 12 places. Phone and wide count the same, and so do all three lenses. There is no grey end-of-list card.

Together the tiles are a place card's height. From `md` the banner takes two grid columns when the grid has two or more, and stretches to its row's cards. On Social it sits in the feed (`inFeed`): 176px tall, at most 640px wide.

## Where Home looks from

The box is a city select (`LocationPicker`): a dark pill with a pin, the city's name and a chevron. A visitor with no pick reads "Monterrey" and Home looks from Distrito Tec (`DISTRITO_TEC_POINT` in `lib/saved-locations.ts`). A tap opens Search's Cities list under it (`CitiesPanel` in `search/SearchCities.tsx`, `lib/cities.ts`: a tab per continent, the countries in their colours). A pick moves Home to the city's centre and is kept on the device (`localStorage` `mesita:guest-location`, kind `city`, `lib/active-location.ts`).

The web has no Current location and no Pick on map. A stored "here" or pin from an older visit still works and the box names it.

## Calls

| Function | Gate | What Home does with it |
| --- | --- | --- |
| `consumer-catalog-list` | open | Ranks once per lens × family (`rankMode` nearby or popular), then fills the next batch by id as the list scrolls. |
| `consumer-premier-ad-record` | open | Counts a Premier card's view and tap. |
| `consumer-event-track` | quiet | Never sent: the web adds no tracking. |

## Words

The `home.*` keys in all three catalogs. The card's green button reads `home.card.discounts` in the visitor's language: **Discounts**, **Descuentos** (es-MX), **Descontos** (pt-BR), as the phone's does. Every card that draws `PlaceBannerRow` follows it. Reserve stays English everywhere.
