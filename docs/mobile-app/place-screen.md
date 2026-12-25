# The place screen

The place screen (`/place/<id>`, `features/place/screens/place-screen.tsx`) is where a guest decides: it shows who the place is, whether it is open, and the ways to act (Reserve and Buy Credits, which holds Bid where the place takes bids). It matches the shared web place screen (`packages/place-profile`) detail for detail, and `scripts/token-parity.ts` checks the tokens ([Token parity](token-parity.md)). The place's data model is [Places](../places/README.md); what its money buttons do is [The money screens](buy-and-pay-screens.md).

## What it shows

1. **The top bar:** a back chevron, the name left-aligned, and a dots menu (a bottom sheet with Claim this business, Upgrade, Report, Cancel). Report opens its own page (`/place/[id]/report`, Pato, MESITA-7392): Closed for good ([Finding out a place closed](../closure/finding-out.md)), Wrong information, Wrong photos or Something else, a note (only Something else needs it), Send. Every one waits on Admin › [Reports](../admins/reports.md).
2. **The white band:** photos, identity, the facts row (Premier chip, category, price, Google's stars with the review count beside them ("4.4 (12K)", MESITA-7649), open or closed, zone, distance), the channel counts.
3. **Five grey tiles:** Like · Maps · Contact · Share · Claim. The fifth is always drawn and always says Claim, whether or not someone runs the place (Pato, 2026-12-17, MESITA-7221; it said Upgrade before). It opens the same menu as the dots: claim the place, upgrade it without claiming ([the Upgrade page](../premier/upgrade-page.md)), or report it. A place someone else runs is reported on the claim screen, which shows its masked owner and Report to Mesita ([Verifications](../verifications/README.md)). Liked is a red heart on the grey tile. Maps opens Google Maps directions; Contact opens the contact page; Share sends the place's link with the guest's share code ([Home, Search and the place cards](home-search-cards.md)).
4. **The Mesita row:** Reserve in black, and directly under it one bonus button, "+20% Buy Bonus" (green, dark words), with the pink Credits row above when the guest holds credit here. It is the cards' button ([Home and Search cards](home-search-cards.md#the-place-card)). The blue Bid Bonus button beside it went (Pato, 2026-12-23, MESITA-7775): Bid is the third choice on the page Buy Bonus opens. Where the place sells no voucher and takes a bid now (the bids read lists it with a bid left, [Bids](../bids/mobile-app.md)), the one button is the bid's: "+50% Bid Bonus", blue with white words, opening the same page, which there holds Bid alone.
5. **Four tabs:** Overview, Reviews, Social, Menu. Menu is one drawing (Pato, 2026-12-18, MESITA-7429: "use emojis or illustrations", never a generated photo; `apps/mobile/shared/assets/place/smart-menu.svg`, the same file as the web's): an open menu whose dishes are the family pictures, then "Smart Menu" and one short line on what Mesita will launch (`smartMenu`, the shared catalog).

Anyone may open the screen, its Menu and its Contact; Offers and Upgrade need an account ([Routing: who may open what](route-access.md)).

## The design system

The screen wears Mesita's one design system ([Design system](design-system.md); MESITA-7618): every colour, corner, gap and type size is a `theme.ts` token, so a screen file writes no number but a size. The five tiles are `ink`, 50pt; the facts are 30pt outline chips (`buttonHeight.small`), 8 apart inside, 8 at the sides; the lit tab is `tint-text` with its 3pt line; the zone pin `tint`, the distance arrow `muted`, open `positive`, closed `danger`; round things (the avatar, the photo counter, the dots, Popular times' bars, a radio, a face) are capsules (`radius.full`); a full-width button (Done in the dots sheet, View in a menu, the link page's buttons) is the system's 50pt capsule; gaps are 4, 8, 12, 16, 20, 24 or 32. The web's place screen (`packages/place-profile`) wears the same: its tiles `ds-ink`, its lit tab `ds-tint-text`, the How it works scene and a sold-out voucher `ds-buy-credits-wash`, Reserve's default the system's pink with dark words and Buy Credits' its green (an app may still set `--reserve` and `--buy-credits`, as the guest web does).

## Phone part by web part

| Phone | Web | What matches |
| --- | --- | --- |
| `place-screen.tsx` top bar | `PlaceTopBar`, `PlaceDetailTitle` | 24pt chevron, no hairline, the name left-aligned, 16pt bold, tracking tight |
| facts row | `profile-summary.tsx` | Premier is a pink chip with dark words and a dark seal, on one line; the zone stops at 180pt; open or closed comes from the place's hours on the phone's clock, read again every ten minutes (`lib/ten-minute-clock.ts`), and Overview's Hours reads the same |
| counts | `channel-stats.ts` (generated) | A count with no number fades its mark, Google's G included, and is read aloud with the reason |
| grey tiles | `ProfileActions` | Maps is always drawn and fades, doing nothing, without a point; it opens `buildDirectionsUrl` (generated); tiles press to 0.99 |
| `offer-row.tsx` | `mesita-row.ts` (generated) | Solid buttons, nothing moves. First Reserve, black, where the place takes bookings (with a live table here, its state in one word, opening its ticket, MESITA-7157), and beside it Pay Bill, black, where the place takes bills (`consumer-pay-place-name-get`), opening the QR (MESITA-7157, on trial); no row when neither shows. Under it the one bonus button, Reserve's height, corner and width (MESITA-7673; MESITA-7775): Buy Bonus with the highest voucher bonus on sale here, or, where the place sells none and takes a bid now (`takesBids`, the bids read's answer, handed in by the route), Bid Bonus in the bid's blue with the bonus a bid starts at (the place read's `bid_pct`), so a bid's percent never reads as a voucher's; either opens the buy page, where Bid is the third choice; neither draws no row |
| `money-merge.ts` | `vouchersLoading` | The money read's answer wins once it has one, "no offer" included; a failed later read keeps the last answer |
| loading | `skeleton.tsx` | Still bones in the page's shape under a working Back; the error screen has Back too |
| Overview, Social, Menu | `box.tsx`, `popular-times.tsx`, `location-hours.tsx`, `empty-screen.tsx` | Card titles tracking tight; "Busiest" muted then the range in semibold; the map's green box while it loads; the distance when known; "No activity here" on an untouched Social; a failed later page says "Couldn't load more." |
| `offers-screen.tsx` rows | `vouchers.tsx` | The size and its bonus pill, the credit as the one big number, "You pay … · +… bonus in 3 h", the lock's word; a 24pt pick circle, a 2pt ink ring when picked; sold out last and faded |
| `offers-how.tsx` | "How it works" | An offer selector (the middle one first), the in-person box, the steps with the picked offer's numbers, the wait from the server's `bonus_after_sec` |
| pay bar | the sticky pay bar | Green "Pay X · Get Y" (`pay-pick.ts`, tested: the button and the checkout name one offer), or grey "Select an offer"; the fine print under it |
| `place-contact.tsx` | the contact sheet | WhatsApp, Call, Instagram, Website first with the web's sub-lines; every row through the place's one link opener |
| brand marks (`components/channel-marks.tsx`) | `channel-icons.ts`, its paths copied by hand | Google, Instagram, Facebook, Uber, OpenTable and Uber Eats are the web's SVGs; tab bodies keep 16pt side margins; the photo counter reads "n / m" |

## Kept apart on purpose

- The dots menu is a bottom sheet.
- The phone's Menu tab lists a place's stored menus in one card under the Smart Menu line; PDF and Drive menus open inside it in a web view.
- A grey fill stands in for the web's grayscale filter.
- The phone's place read never sends `distance_km`; the distance comes from the guest's point.
- `ten-minute-clock.ts` is mirrored by hand, not generated, because `sync-shared` refuses modules that import React.
- Contact keeps Facebook, OpenTable, Uber Eats and Google Maps after the web's four rows. Every row wears its service's own icon in its own colors, a 36px tile with a white mark (Pato, 2026-12-18, MESITA-7404): WhatsApp and Call green, Instagram's gradient, Website and Facebook blue, OpenTable red, Uber Eats green, and Google Maps' pin on white (`contactTiles` in `channel-marks.tsx`).
- The Offers bar has no saved-card line and no paying state: the phone's Pay opens the buy screen, where payment happens.
- A Maps destination with no point and no address is the place's name alone.

## Social's live new-posts bar

`features/place/screens/social.tsx`: while the place screen is on screen, `useLiveFeed` holds the shared `feed:all` Realtime channel, and each like of this place adds one to "N new posts", a 36pt row as the card's first row. A tap drops the pages below the newest, reads again and clears the count, so new rows land on top. The list never moves by itself, a `resync` is ignored, and nothing polls ([Realtime](../realtime/README.md)).
