# A2. The mobile app

One native app for iPhone and Android in `apps/mobile`, on Expo SDK 58. It is the only guest app, and it also carries the owner's Business side ([13. Two sides](mobile-app-business-side.md)). It has its own internal structure and calls the same Edge Functions as the web apps. The web guest app (`apps/web-consumer`) is deleted; do not rebuild it. mesita.ai's browse-only guest pages live in `apps/web-landing`.

What holds everywhere:

- Every local command reads its public config from `eas.json` through `scripts/with-env.mjs`.
- A session refresh that Auth answers with a 5xx or 429 is a network failure, so it never signs a guest out.
- The app checks for an update on resume and applies a downloaded one after 30 minutes away, and only when no task is open ([8. Surviving a backend that changes daily](mobile-app-surviving-backend-changes.md)).
- Crash reports are sent only when the build has a Sentry DSN.
- A push for a reservation carries the place name and the state, never an amount.
- Me › Settings reaches Share Mesita and Delete account (App Store 5.1.1(v)).
- Pay's search lists Google-only places under the Mesita ones with a "Not on Mesita" mark and no button (`consumer-places-suggest`, fast mode, one session per typed search).
- PDF and Drive menus are drawn in the menu screen in a web view (a Drive menu's `/preview`; a PDF itself on iPhone, through Google's embedded viewer on Android), with the browser sheet only when the frame fails.

The other A2 pages hold the stack, the folders, the layer rule, routing, data, the design system and each group of screens; [Docs › Apps](README.md) lists them.

## The place screen, phone to web

The phone's place screen (`features/place/screens/`) matches the shared web one (`packages/place-profile`) detail for detail. Each phone part and the web part it copies:

| Phone | Web | What matches |
|---|---|---|
| `place-screen.tsx` top bar | `PlaceTopBar`, `PlaceDetailTitle` | 24pt chevron, no hairline, the name left-aligned, 16pt bold, tracking tight |
| facts row | `profile-summary.tsx` | Enriching is solid emerald with a white spinner; Premier is the gold chip with the black seal; the zone stops at 180pt; open or closed comes from the place's hours on the phone's clock, read again every ten minutes (`lib/ten-minute-clock.ts`), and Overview's Hours reads the same |
| counts | `channel-stats.ts` (generated) | a count with no number fades its mark, Google's G included, and is read aloud with the reason |
| grey tiles | `ProfileActions` row 1 | Maps is always drawn and fades, doing nothing, without a point; it opens `buildDirectionsUrl` (`maps-link.ts`, generated); tiles press to 0.99 |
| `offer-row.tsx` | the Mesita row (`mesita-row.ts`, generated) | three solid buttons, nothing moves: Reserve (red) where the place takes bookings, Booking or Booked and the time with a table here; Buy Credits (green) while vouchers sell, inert while the first money read is out; Bid Credits (blue) only where the place read's `bids` is true; no row when none of the three shows; the pink Credits row above with credit here |
| `money-merge.ts` | `vouchersLoading` | the money read's answer wins once it has one, "no offer" included; a failed later read keeps the last answer |
| loading | `skeleton.tsx` | still bones in the page's shape (band, sticky row, inert tabs, six cards) under a working Back; the error screen has Back too |
| Overview, Social, Menu | `box.tsx`, `popular-times.tsx`, `location-hours.tsx`, `empty-screen.tsx` | card titles tracking tight, "Busiest" muted then the range in semibold, the map's green box while it loads, the distance when known; Social's failed read is centred with a fitted button, a failed later page says "Couldn't load more." and Show more retries; "No overview yet" while the Enricher builds a Google-only profile, "No activity here" on a Social nobody has touched |
| `offers-screen.tsx` rows | `vouchers.tsx` | the size and its bonus pill, the credit as the one big number, "You pay … · +… bonus in 3 h", the rule or the lock's word; a 24pt pick circle in a 48pt column, a 2pt ink ring when picked; sold out last and faded |
| `offers-how.tsx` | "How it works" in `vouchers.tsx` | a window under the rows: an offer selector (the middle one first), the in-person box, the steps with the picked offer's numbers, the wait from the server's `bonus_after_sec` |
| pay bar | the sticky pay bar | green "Pay X · Get Y" (`pay-pick.ts`, tested: the button and the checkout name one offer), or solid grey "Select an offer"; the fine print centred under it: never expire, then no refund and the invoice |
| `place-contact.tsx` | the contact sheet | WhatsApp, Call, Instagram, Website first with the web's sub-lines; every row through the place's one link opener; the empty card bordered |
| brand marks | `channel-icons.ts` (generated) | Google G, the Instagram gradient tile, Facebook, Uber, OpenTable and Uber Eats are the web's SVGs; every tab body keeps 16pt side margins; the photo counter reads "n / m" |

Kept apart on purpose:

- The dots menu (Upgrade, Claim this business) is a bottom sheet.
- The phone's Menu tab lists stored menus in one card.
- A grey fill stands in for the web's grayscale filter.
- The phone's place read never sends `distance_km`, so the distance comes from the guest's point.
- `ten-minute-clock.ts` is mirrored, not generated, because `sync-shared` refuses modules that import react.
- Contact keeps Facebook, OpenTable, Uber Eats and Google Maps after the web's four rows.
- The Offers bar has no saved-card line and no paying state: the phone's Pay opens the buy screen, where the payment happens.
- A Maps destination with no point and no address is the place's name alone.

Parity is checked by `scripts/token-parity.ts` ([15. Token parity](mobile-app-token-parity.md)).

## Social's live new-posts bar

`features/place/screens/social.tsx`: while the place screen is the one on screen, `useLiveFeed` holds the shared `feed:all` channel, and each like of this place (`{ kind: "feed", id: <place id> }`, compared case-blind) adds one to "N new posts" (`social.newPosts`), a 36pt row on the grey fill as the card's first row, above the empty screen when there is nothing yet. A tap drops the pages below the newest, reads it again and clears the count, so the new rows land on top. The list never moves by itself, a `resync` is ignored, and nothing polls.
