# C1.1 Home on the web

**Off since MESITA-6683.** Home and Search merged into Discover, which is Search's screen at `/` ([C1.2](search.md)); `/home/*` sends there. What follows describes the Home components still in the repo, unused, until a sweep removes them.

Home is the phone app's Home in the guest frame of `apps/web-landing`, behind `GUEST_WEB` like every guest page ([C. The landing](overview.md)).

## Addresses

`/` and `/home/nearby` open on Nearby, `/home/popular` on Popular, `/home/social` on Social ([C1.4](social.md)). A tap on Nearby or Popular swaps the address in place (`history.replaceState`), and `?row=<family>` opens one family. `/` is drawn by `app/page.tsx`; the lenses live in `app/(guest)/home/`. `routes.ts` lights the Home tab on every lens.

## The screen

`src/components/guest/home/` keeps the phone's data and actions with two layouts. Each place renders both cards and CSS shows one. The loading frame (`HomeLoadingFrame`, `RowFallback`) has the same two looks, so nothing moves when the places land.

- **From `md`:** a card grid, no map, under the shell's top bar ([C. The landing](overview.md)). Every block sits in one column (`WIDE_COLUMN`: at most 1360px, centred, 24px in at the sides, 40px from `lg`), so the header, the cards and the pair share one left and one right edge. The header (`WideHomeHeader`) scrolls with the cards, on a full-width plum band (`WIDE_HEADER_BAND`, brand-pink-950 `#47071f`) under the wine bar; the cards stay on white:
  - Two rows (MESITA-6681, Pato: "simply do this: cities, categories, restaurants. thats it."): row 1, 32px under the top, every city in one scrolling row of 60px circles, each its icon (`CITY_ICONS`) on its country's colour and its name under it, the chosen one ringed white and bold; a tap sets the city (`setActiveLocation`). Row 2 the families. There is no search field (Search is in the side menu) and no Nearby · Popular · Social pills: from `md` Home ranks by Nearby. Tapping the lit family again clears it back to All, here, on the phone layout and in the phone app.
  - Row 2, 24px under it: Menu (opens every family), All and every family as the phone's circles, larger, in a full-width grid (`repeat(auto-fill, minmax(76px, 1fr))`): a 60px circle with its emoji picture and the 13px name under it, the circles white at 10% with a white hairline, the chosen one white with a bold name, the names white; the band ends 28px under the grid.
  - Social (`SocialHome`) draws row 1 only, its pills linking each lens.
- **Below `md`:** it copies the phone app. The header is the wordmark with the city box at the right (`HomeTopBar`), then, on the same plum band as the wide header, the app's lens bar (three equal boxes with their pictures, the chosen one white with plum words, the others a white hairline, 18px under the header, the same gap as from the bar to the circles' tops) and the round family pictures with their white names (the chosen circle white), and one column of `PhoneRowCard` rows (the photo square left, the facts and buttons right).
- Touch pull-to-reload works. There is no wheel reload on a computer.

## The grid

`ROW_LIST` in `place-grid-classes.ts`: from `md`, in the wide column, as many columns of 260px or more as it holds (`repeat(auto-fill, minmax(min(260px,100%),1fr))`; four at a 1440px window and wider, since the column stops at 1360px), 24px between columns and 32px between rows, 28px under the header and 64px at the foot.

## The card

`PlaceRowCard`, from `md`: no border, fill or shadow.

- From `md` each card is a white box (MESITA-6664): a hairline, 12px corners (MESITA-6672: the guest web's corners are tighter everywhere, an 8px base, boxes 12px, photos and card buttons 10px), 12px inside on every edge.
- The photo is 4:3 with 10px corners, and nothing on it but a Premier place's white **Promoted** pill at the top left.
- The name, 17px bold on one line, then up to three grey 14px lines (`PlaceGridFacts`, each only when the place has it): "$ · Taco restaurant", "2.3 km · ★ 4.7 (8.9K)", then **Open** in green or **Closed** in red and the hour (`PlaceOpenLine`).
- The like bar, when someone liked the place.
- At the card's foot, so they line up across a row, two rows of 44px round pills: **Reserve** (red) and **Discounts** (green), both opening `/app`. A place that takes no reservations, or sells no credits, shows that pill grey and disabled, never hidden, so both always sit in the same spot. Then **Like** (opens `/app`) and **Share** (sends `https://mesita.ai/place/<slug>`), grey pills (`CardActions size="grid"`). A Google-only row has no Like · Share.
- The photo and the facts open `/place/<slug>`.
- Search's rows and the phone row keep the gold Premier pill and smaller buttons (`PremierPill` and `PlaceBannerRow` defaults). The phone row follows the same rule: Reserve and Discounts always sit in the same spot, and one the place does not offer is grey, disabled and `aria-disabled`, never hidden; a Google-only row shows both grey (MESITA-6629).

**One place in the answer** is one normal card in the grid's first column.

## The Your place · Referrals pair

`HomeBanner` draws two tiles side by side: white words, a white round icon at the bottom right, no price.

- **Your place** (ink; "Run a restaurant or bar?", "Add it or upgrade it") opens Add a place (`components/guest/add/AddPlaceDialog`): find the place, open it free if Mesita has it, else pay the server's price on Stripe Checkout. Back from Stripe (`?place_create=<row>`) the dialog waits and opens the new place.
- **Earn 50%** (pink; "Know local restaurants that aren't on Mesita?") opens the Referrals modal (`components/guest/app/AppDialogs.tsx`, MESITA-6664): Earn 50%, the deal in one line (they pay 10% less, you get 50% of what they pay), the two store boxes, and "Your code lives in the Mesita app, under Referrals." Referrals live in the app's Me; the guest web has none.
- The copy is the phone's `home.banner` ([Home, Search and cards](../mobile-app/home-search-cards.md)).

**Where it sits** (`home-pairs.ts`): after the 12th place, then after every 24th from there (36, 60, …), and once more closing the list when no more will load, unless a pair already sits within its last 12 places. Phone and wide count the same, and so do all three lenses. There is no grey end-of-list card.

Below `md` the tiles are a phone row's height. From `md` the pair spans the whole grid, to the cards' edges: two tiles of 320px or more side by side (stacked in a narrower column), at least 180px tall, a 32px extra-bold title and a 48px round icon. On Social it sits in the feed (`inFeed`): 176px tall, at most 640px wide.

## Where Home looks from

The box is a city select (`LocationPicker`): a pin, the city's name and a chevron, a dark `#141414` pill with white words in the phone header and, from `md`, a white-hairline pill 60px tall in the plum header row, at the right of the search field (MESITA-6665, MESITA-6670; it sat in the top bar). A visitor with no pick reads "Monterrey" and Home looks from Distrito Tec (`DISTRITO_TEC_POINT` in `lib/saved-locations.ts`). A tap opens the city modal (`CitiesModal` in `search/SearchCities.tsx`, MESITA-6681), the same as Search's. A pick moves Home to the city's centre and is kept on the device (`localStorage` `mesita:guest-location`, kind `city`, `lib/active-location.ts`).

The web has no Current location and no Pick on map. A stored "here" or pin from an older visit still works and the box names it.

## Calls

| Function | Gate | What Home does with it |
| --- | --- | --- |
| `consumer-catalog-list` | open | Ranks once per lens × family (`rankMode` nearby or popular), then fills the next batch by id as the list scrolls. |
| `consumer-premier-ad-record` | open | Counts a Premier card's view and tap. |
| `consumer-event-track` | quiet | Never sent: the web adds no tracking. |

## Words

The `home.*` keys in all three catalogs. The card's green button reads `home.card.discounts` in the visitor's language: **Discounts**, **Descuentos** (es-MX), **Descontos** (pt-BR), as the phone's does. Every card that draws `PlaceBannerRow` follows it. Reserve stays English everywhere.
