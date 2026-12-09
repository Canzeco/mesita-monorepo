# C1.1 Home on the web

J4 put the phone app's Home in the guest frame, behind `GUEST_WEB` like every guest page. Off, `/` is the landing, still prerendered static, and `/home/*` answers the old "Open Mesita" page (`proxy.ts`, MESITA-6439).

- **Addresses.** `/` and `/home/nearby` open on Nearby, `/home/popular` on Popular; a lens tap swaps the address in place (`history.replaceState`), and `?row=<family>` opens one family. `/` draws the frame itself (`app/page.tsx`: it cannot sit in the `(guest)` group beside the landing) and reads the request only when the switch is on; the lenses live in `app/(guest)/home/`. With the switch on, `home` leaves the guest roots in `lib/app-return.ts`, and `routes.ts` lights the Home tab on both lenses.
- **The screen** (`src/components/guest/home/`) keeps the phone's data and actions but has its own layout since MESITA-6480 (Pato 2026-12-09, [design](https://claude.ai/artifact/JSgEjWC9uxR2KjpR1Cv8Br)): one top bar (`HomeTopBar`: the Nearby · Popular · Social switch, a small segmented control; the location box; from `lg` Sign in and Get the app at the right), then the families row of text chips (a Menu icon chip, All, then the families; no pictures; the chosen chip is ink; Menu opens every family as wrapping chips), then the cards. Social is J8's, [C1.4](landing-social.md). Touch pull-to-reload stays; the computer's wheel reload does not.
- **The grid** holds as many columns of 260px or more as the centre fits (`repeat(auto-fill, minmax(min(260px,100%),1fr))`): one on a phone, four on a 1440px desktop with no place open. 16px between columns, 24px between rows.
- **The card** (`PlaceRowCard`): the photo 4:3 on top with 16px corners, the Premier pill (Promoted) on it and a heart at its top right; under it the name on one line, the three fact lines, the like bar, then Reserve (red) and **Buy Credits** (green) when the place has them. The heart, Reserve, Buy Credits and the "Not on Mesita yet?" row open `/app`. The photo and the facts open `/place/<slug>` (J5).
- **One place in the answer** (one card and no more to load): the card draws wide, the photo beside the facts once the centre is 640px wide, a 24px name, and Like · Share as buttons (Share is the web's: the browser's share sheet, else the link is copied). On Nearby a grey row under it says that is every place nearby so far and offers **See Popular**, which swaps the lens.
- **Not on Mesita yet?** closes each batch as a quiet row across every column: a dashed hairline, a pink plus, the two lines, and Add in pink with the phone mark.
- **Where Home looks from.** Three choices, kept on the device (`localStorage` `mesita:guest-location`, `lib/active-location.ts`): **Distrito Tec** (25.6514, -100.2895), where every visitor starts; **Current location**, the browser's fix, asked only when the visitor taps it; and **Pick on map**, a pin step on the Maps JavaScript API (`@vis.gl/react-google-maps`, key `NEXT_PUBLIC_GMP_KEY`; with no key the map says it did not load). There is no search and no street name: `consumer-places-suggest` and `consumer-geocode-reverse` are quiet for a visitor, so a pin reads "Pinned spot". Distance on a card is measured from that point.
- **Calls.**

| Function | Gate | What Home does with it |
| --- | --- | --- |
| `consumer-catalog-list` | open | Ranks once per lens × family (`rankMode` nearby or popular, a seed per mode, pools keyed `anon`), then fills the next batch by id as the list scrolls. |
| `consumer-premier-ad-record` | open | Counts a Premier card's view and tap, as the old web did. |
| `consumer-event-track` | quiet | Not called: no new tracking on the web. |

- **CSP.** `script-src` and `connect-src` add `https://maps.googleapis.com`, `style-src` adds `https://fonts.googleapis.com` and `font-src` `https://fonts.gstatic.com`, for the pin step's map.
- **Words.** The `home.*` keys in all three catalogs; Reserve and Buy Credits stay English everywhere, as on the phone.
