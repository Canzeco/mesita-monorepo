# 16. Home, Search and the place cards

How the phone app's Home and Search lists behave, and the share code every place link carries. The rest of the guest app is in the other A2 pages; ranking is in Docs › Discovery.

## Home

- **The layout.** The dark header row (the wordmark and the location box), then two bars: Nearby · Popular · Social, three equal segments, each with its icon, the chosen one ink (`lens-bar.tsx`); under it the families row, hidden on Social: Menu pinned, then All and every family (`family-strip.tsx`). Menu opens the Categories window (All, then the families); a family narrows the chosen lens, and each lens and family pair is its own list. Then one column of place rows. Social's feed shows under the same header and bars. The temporary score label follows Discovery's Score overlay switch.
- **Home opens on Nearby.** The bar's Home tab, tapped from another tab or from Home's Popular or Social, lands on Nearby with the All family (`openHome` in `features/discovery/location-context.tsx`). A tap on Home while already on Nearby does nothing. A link that names a lens keeps it.
- **A pull at the top reloads the feed.** The question gets a new seed, so the rank draws a new order with unseen places first (Docs › Discovery). The old cards stay until the new ones land. The system's pull wheel is hidden; the app's ring spins at the top while it reloads and under the last card while the next batch loads. A failed pull keeps the old list and says so. The error state's Try again is not a reload: same seed, same order. Scrolling the cards down folds the families row away; Nearby · Popular · Social stay under the header. A scroll back up, the top, or another lens, family or reload brings the row back (MESITA-6684).
- **One banner closes each batch.** After the last place of each batch round, and after the last row once nothing is left, Home shows the same banner (`promosOf` in `home-screen.tsx`, `HomeBanner` in `add-place-row.tsx`): two tiles side by side, together exactly a place card's height (`PlaceCardHeight` copies the card's photo and info split). Ink **Your place** ("Run a restaurant or bar?", "Add it or upgrade it") opens **Find your place** (`/place/upgrade`, members only, `UpgradeFindScreen`): the guest searches Mesita's places (Search's own `consumer-places-suggest`, Google-only rows left out, and none found offers Add a place with the term) and a tap is the Upgrade press, `openPlaceUpgrade`: it mints the upgrade flow and opens the place's claim with `?flow=`, or, for the place's own owner, its Upgrade page with `?flow=`; someone else's place says it is managed by its owner under the row ([Upgrade through the claim](../premier/upgrade-via-claim.md)). Pink **Earn 50%** ("Know local restaurants that aren't on Mesita?") opens Me › Referrals. Home shows no add price; the Add screen does. Saved and Social carry no banner.

## Location

The Location window (`features/discovery/screens/location-screen.tsx`) has two parts, in this order. There is no search, no saved pins and no Pick on map.

- **Current location**, one row on top. Location permission is asked only on its tap; a refused one sends the next tap to Settings. Once chosen, the row names the area under the fix, and the choice follows the phone when it moves 100 m or more (`location-context.tsx`).
- **The city list** (`components/cities-list.tsx`, the web's too): a hint, continent tabs, each country as a caption with its colour dot, and its cities in two columns with the city's mark on a disc in the country colour. `features/discovery/cities.ts` is a hand copy of `apps/web-landing/src/lib/cities.ts`. A change starts on the web and is copied here. The colours live in theme `countryColors`, and the names are `guest.search.cities.<iso>`, the same keys as the web. A pick sets Home and Search to the city's centre. A city with no places shows Home's usual empty state, as on the web.
- The choice is kept in plain storage `mesita.location`. Home's box reads the city's name ▾, or "Current location". Distrito Tec, the default, keeps its point and reads "Monterrey" with the Monterrey row chosen. That is the web's rule, so ranking does not move.
- **On launch, an older choice is migrated** (`migrateStoredChoice` in `cities.ts`). A stored pin or autocomplete pick becomes Monterrey at once. If Location is already allowed, it then becomes Current location. It is never asked at launch, and a choice made in the meantime stands.

## The place card

On Home's ranked rows the photo and the info box sit side by side; in the info box, top to bottom under the name and facts (`features/discovery/components/place-card.tsx`):

1. **The like bar**, when someone liked the place: up to three faces and one sentence ("Ana and 7,012 others like this"), with no box, at Reserve's height (`likes-bar.tsx`). The faces and their order are the server's answer; a face is the photo, else the initials, else the no-photo face. A tap opens the place. Never on the map card or a Google-only card.
2. **Reserve | Discounts** on one row as two equal halves, words only; one alone takes the row and keeps its mark. Reserve is red and names a live table's status when the guest holds one here; Discounts is green, reads "Descuentos" in Spanish (`place.cardOffer`, as the web's card), and opens the place page, where the buttons stay Reserve · Buy Credits · Bid Credits. No Reserve and no credits, no row.
3. **Like · Share** (a Google-only card shows **Add** instead). Share sends the place's link with the guest's share code.

The web copies this card at phone width (`PhoneRowCard` below `md`), so this card is the source. The web's wide grid card (16:10 photo, white Promoted pill, 38px buttons) is a wide-screen layout, not the phone's.

Search's map card is the same card with `map` set: the photo and the info box side by side, 5 to 8 (`search-card.tsx`). The info box holds the name on one line, the facts, then the Reserve | Discounts row and the Like · Share row pinned to its bottom. It has no like bar.

## Search

- **The map is the page.** Floating on it: the white bar (Locate · the field with Clear · Ask AI; `search-header.tsx`), then Menu pinned and the family chips sliding beside it, All at first. The sight is the middle of the clear window between the chips and the cards, with a ring around it that pulses while a load runs. A load goes out at the sight with the clear window as `bounds`. A pan reloads when the map rests, at most once every `reloadIdleSec` and only past `reloadMinViewportPct` of the last screen (both the server's); any move cancels a pending reload, and a failed load keeps the last set on screen.
- **Pins.** A pin tap selects, then flies to the sight, then opens; no tap moves the camera natively (`moveOnMarkerPress` off). Swiping the rail selects the pin. Typing shows the results box and the results' pins in place of the catalog's; a place pick anchors the map there and is card one; a location pick fits that location's extent. The search session token is renewed after every pick or clear.
- **Add a place is the last row of the results.** The slim black "Not on Mesita yet? · Add a place" row sits under the results and under No matches, never while the first answer loads, on an error, or for a signed-out visitor. A tap opens the Add screen with the typed text and the map's point (`results-panel.tsx`).
- **The map's card rail.** One card a page, centred, with the black Add card ("Add a new place to Mesita") first, off-screen to the left, the same height as a place card. A small ‹ x/n › box floats above the centred card's top-left corner and steps one card, as a swipe does; the pin follows. Every map card is one height (`MAP_CARD_HEIGHT` in `search-card.tsx`), the height of a card with the Reserve | Discounts row, so a place with neither never shrinks the rail.

## The place's Tags

Each family chip in a place's Overview › Tags wears the family's bundled picture, the same one as the Home and Search chips (`src/components/family-pictures.ts`), then its name. The family's emoji is never drawn as text, because iOS drew one as "?". A family with no picture shows its name alone.

## Share codes

Every place link a member shares ends in `?s=` and the member's share code: 8 letters and digits with no look-alikes, made on first ask by `consumer-share-code-get` (`share_codes`). It is not the member number and names nobody.

1. A link with a code opened in the app (`features/auth/share.ts`) records one open through `consumer-share-open-track` (`share_opens`: code, place and a random id for this install; never an account, never a location).
2. The code is kept on the install for 30 days, first link wins. A guest already signed in captures nothing.
3. At sign-in the app hands it to `consumer-phone-signin`, which credits the account in `share_signups` only when the account was made in the last 60 minutes, the link was opened within 30 days, and the code is someone else's (`_shared/social/share-codes.ts`). One credit per guest.

There is no reward and no screen for it: the numbers are opens and new guests per code and per place, read in the database.
