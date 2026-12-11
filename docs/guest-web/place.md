# A place on the web

A place on mesita.ai is the phone app's place screen, read-only, at one permanent address, `/place/<slug>`. It is the page the phone's Share sends and the page search engines index. The screen itself comes from the shared package `@mesita/place-profile` ([Discovery](../discovery/README.md) explains what a place holds); the web adds its own buttons, which open the app for anything that needs a person. Opening a place is the only moment the web writes: two anonymous counters, a view and a share open.

## One address per place

The id form (`/place/<uuid>`) and any other spelling of the slug answer a permanent redirect to `/place/<slug>`, keeping the query, so a share code `?s=` still counts. A place with no usable slug keeps the address as written. `places.slug` is unique.

`src/lib/load-place.ts` reads the place once per request (`readPlaceRecordOnce`, React `cache()`) on the server, through `consumer-place-get` with the publishable key and no cookie, and maps it with `placeRowToDetail`. The page, its link card and its structured data share that one read.

- An empty id or a reserved route word (`search`, `place`, `google`, `map`, `discover` and others in `RESERVED_PLACE_SEGMENTS`) redirects to `/`.
- **Only a 404 is a gone place:** it redirects to `/?gone=<id>`. Discover does not read `gone`, so the visitor simply lands on the map; the notice that says the place is gone (`place/PlaceGoneNotice.tsx`) is mounted only on the card grid.
- Any other failure (a 500, the network) is the place's error screen, with Back and Try again (`place/error.tsx`), so a blip never reads as a deleted place.
- A stray `%` in the address is read as text, never a 500.

## Where it draws

- **Opened from a card.** A card is a link to `/place/<slug>`. The `@place` parallel slot of `(guest)/layout.tsx` intercepts it (`@place/(.)place/[id]`), so the page under it stays. From `md` the place is the centred white modal over a dark scrim ([The frame](frame.md#the-place-modal)); below `md` it is a full screen with Back.
- **Pasted or shared.** `app/(guest)/place/[id]/(profile)/page.tsx` draws the place itself, as the same modal from `md` over the card grid described below, and as a full screen below `md`.
- **Contact and menus** opened from the modal stay in it. A Contact or menu address opened directly is a full screen.
- **Back** goes back in history, else to `/`. The side menu lights Discover.

## The screen

`PlaceView.tsx` draws `@mesita/place-profile`'s `PlaceProfile` with the web's actions (`place/place-actions.tsx`).

- **The top row** is four tiles: Like · Maps · Contact · Share.
  - **Share** uses the system sheet, else copies the link ("Link copied" for two seconds). It carries no share code of its own and counts nothing.
  - **Maps** asks first (`MapsLeaveModal`), then opens Google Maps in a new tab.
  - **Contact** opens `/place/<slug>/contact`, the phone's rows (call, website, socials). Only `tel:`, `mailto:` and `http(s)` links open; any other scheme does nothing.
- **A menu** opens `/place/<slug>/menu/<n>` (`MenuViewer.tsx`): an image or a PDF drawn here with zoom (pdf.js), a Google Drive file in Google's own preview frame, anything else an "open in a new tab" fallback. A PDF on a host the CSP does not allow falls back the same way.
- **The action row** is Reserve · Buy Credits · Bid Credits (red, green, blue). Bid Credits shows only where the place read's `bids` is true. A place with none of the three draws no row.
- **What opens the app.** Like, Reserve, Buy Credits, Bid Credits and Credits wear a small phone mark, and one line under the action row says "Opens in the Mesita app" (the package's `PlaceActions.needsApp`). Each opens the `/app` page with a full load (`openApp`), not a modal. The addresses `/place/<slug>/reserve`, `/offers` and `/upgrade` redirect to `/app`.
- **The dots** (`PlaceMoreMenu.tsx`), Mesita places only: **Upgrade** (opens `/app`; shown unless the read says `can_upgrade: false`), **Claim this business** (opens Mesita Business in a new tab: `NEXT_PUBLIC_BUSINESS_URL`, else `business.mesita.ai`), Cancel. A Google-only place has no dots.

## The Social tab

The place's Social tab (`components/guest/home/SocialPlaceList.tsx`, passed as the package's `renderSocial`) lists who viewed and liked this place, through `consumer-activity-list` with `place_id`. It shows what the server sends anyone without an account: every person is "Guest" with their age on their sex's colour, never a photo or a handle, and the time cut to its day ("3d"). The words are "views" and "likes", never "visits". **Show more** reads the next page (paged by `shown`, how many rows the list already holds); there is no Realtime and no timer. With nobody yet it shows the package's "No activity here". A person's face and name open `/app`. What Social is is [Social](../social/README.md).

## Counts

`place/track.ts`. Both are fire-and-forget: a count that fails is never the visitor's problem.

- **A share open.** A share link's `?s=<code>` (eight lower-case letters and digits) leaves the address at once and is counted once through `consumer-share-open-track`, with a random per-browser visitor id. No cookie.
- **A view.** `consumer-activity-track` `{ kind: "viewed", place_id, anonymous_id }` with a random per-tab id, Mesita places only. The anonymous gate lets only `viewed` through for a visitor; `ef-caller-acl.test.ts` checks it still does.

## The link card and the tab title

`lib/place-metadata.ts` `generateMetadata` gives the place's name, a line (★ rating · price · family · zone) and `/og/place/<slug>.jpg` (`app/og/place/[file]/route.tsx`), drawn by next/og and turned into a JPEG through `sharp` so WhatsApp keeps it. A gone place, or one with no photo, gets the site's own `/opengraph-image`. The tab names the place on a card-opened place too, and on its Contact and menu pages. The image route is not behind the switch. The place's canonical address and structured data are [Search engines](seo.md).

## Behind a pasted address

From `md` a pasted place draws over the guest web's **card grid** (`components/guest/home/HomeScreen.tsx`, ranked Nearby), the last place the old Home screen still shows. The grid reads `consumer-catalog-list` from the device's stored city, else Distrito Tec. On top, a plum band with every city as a row of circles (a tap stores that city on the device) and the families as round pictures (a tap filters; tapping the lit one clears it). Then white cards of 260px or more: a 4:3 photo (a Premier place's **Promoted** pill on it), the name, up to three grey lines (price and kind, distance and rating, Open or Closed), the likes bar, then Reserve and Discounts and Like and Share pills. Here every app button is a plain link to `/app`. After the 12th place, then every 24th, sits a pair of tiles: **Your place** (opens Add a place) and **Earn 50%** (opens the Referrals modal). Closing the place modal goes back in history, or to Discover on a link opened in a fresh tab, so the grid is seen only behind the place.

## The switch off

`src/proxy.ts` answers `/place/*` with the "Open Mesita" page, so a shared place link still opens in the app ([What the guest web is](overview.md#the-switch-guest_web)).
