# A place on the web

A place on mesita.ai is the phone app's place screen, read-only, at one permanent address, `/place/<slug>`. It is the page the phone's Share sends and the page search engines index. The screen itself comes from the shared package `@mesita/place-profile` ([Discovery](../discovery/README.md) explains what a place holds); the web adds its own buttons, which open the app for anything that needs a person. The small modals over a place (Maps, More, Share) are the frame's white sheet ([The frame](frame.md#the-modals-look)). Opening a place writes two anonymous counters, a click and a share open.

## One address per place

The id form (`/place/<uuid>`) and any other spelling of the slug answer a permanent redirect to `/place/<slug>`, keeping the query, so a share code `?s=` still counts. A place with no usable slug keeps the address as written. `places.slug` is unique.

`src/lib/load-place.ts` reads the place once per request (`readPlaceRecordOnce`, React `cache()`) on the server, through `consumer-place-get` with the publishable key and no cookie, and maps it with `placeRowToDetail`. The page, its link card and its structured data share that one read.

- An empty id or a reserved route word (`search`, `place`, `google`, `map`, `discover` and others in `RESERVED_PLACE_SEGMENTS`) redirects to `/discover`; a place that is gone redirects to `/discover?gone=<id>`.
- **Only a 404 is a gone place:** it redirects to `/?gone=<id>`. No page reads `gone`, so the visitor simply lands on the map and no notice says the place is gone.
- Any other failure (a 500, the network) is the place's error screen, with Back and Try again (`(profile)/error.tsx`, in the place's own window from `md`), so a blip never reads as a deleted place.
- A stray `%` in the address is read as text, never a 500.

## Where it draws

- **Opened from a card.** A card is a Next `Link` to `/place/<slug>`, a soft navigation on every page, Discover included. The `@place` parallel slot of `(guest)/layout.tsx` intercepts it (`@place/(.)place/[id]`), so the page under it stays mounted: the map, the cards and the search field never blank or reload behind the modal. From `md` the place is the plain centred white modal over a light dim ([The frame](frame.md#the-place-modal)); below `md` it is a full screen with Back.
- **Pasted or shared.** `app/(guest)/place/[id]/(profile)/page.tsx` draws the place itself, as the same modal from `md` over Discover's map, and as a full screen below `md`.
- **Wide from `lg`** (1024px, MESITA-8176): the modal is up to 1080px across, in two columns. Left, standing still: the photo, the name, the Premier and Partner chips, the facts, the five tiles, Reserve and Prepay, and Get the app at the foot. Right: the tabs, pinned over what scrolls, and a round close. Overview's boxes sit two across, the photos over both. **Partner** says the place sells a voucher with a bonus now. The three outside counts are for the narrow screen. It is one set of components laid out by CSS (`wide.ts` in the package) and a host asks for it (`PlaceProfile`'s `wide`): the Business preview and Admin don't, and keep their shape.
- **Contact and menus** opened from the modal stay in it. A Contact or menu address opened directly is a full screen.
- **Back** goes back in history, else to `/discover`. The top bar lights Discover.

## The screen

`PlaceView.tsx` draws `@mesita/place-profile`'s `PlaceProfile` with the web's actions (`place/place-actions.tsx`).

- **Google's stars** are a fact in the facts row, after the price: a yellow star and the rating alone ("4.5"), only when Google has one (Pato, MESITA-7398). The review count stays at the top, and place cards show no stars.
- **The top row** is five tiles: Like · Maps · Contact · Share · More.
  - **More** opens the place's menu: claim it, or upgrade it without claiming. The page has no three dots and its name is centred (Pato, 2026-12-28, MESITA-8120).
  - **Share** uses the system sheet where the browser has one; elsewhere it opens the **Share modal** (`ShareModal.tsx`): "Share {place}", one line, and the place's address in a field with a black Copy, then "Link copied" for two seconds. It carries no share code of its own and counts nothing.
  - **Maps** asks first (`MapsLeaveModal`: a map tile, "Open Google Maps?", a black Open Google Maps and a grey Not now), then opens Google Maps in a new tab.
  - **Contact** opens `/place/<slug>/contact`, the phone's rows (call, website, socials) on hairlines, each with a rounded tile (all grey). Only `tel:`, `mailto:` and `http(s)` links open; any other scheme does nothing.
- **The app bar** (`GetAppBar.tsx`, MESITA-7399) stays at the foot while the profile scrolls: the dark plum Mesita tile, "Reserve, pay and save" and a black **Get the app**, which opens `/consumer-app`.
- **The Menu tab** is one drawing, an open menu with dishes on it, then "Smart Menu" and one short line (MESITA-7429, `soon-screen.tsx`), on every web surface that draws the place.
- **A menu** opens `/place/<slug>/menu/<n>` (`MenuViewer.tsx`): a header with a grey tile, the menu's name and an open-in-a-new-tab button, the file on a grey stage, then an image or a PDF drawn here with zoom (pdf.js; minus, the percent and plus in one white floating pill), a Google Drive file in Google's own preview frame, anything else an "open in a new tab" fallback. A PDF on a host the CSP does not allow falls back the same way.
- **The action row** is Reserve, black, over one button, **Prepay**, green with dark words and a small white tag holding the highest bonus on sale ("+20%"), the row's full width (MESITA-8176; the phone still says "+20% Buy Bonus"). The shared screen can draw a blue **Bid** instead, its tag the same, where the place sells none and its host says it takes a bid now (`PlaceActions.takesBids`). The guest web has no bids read, so it draws no Bid (MESITA-7775, [Bids](../bids/mobile-app.md)). Bid is a choice inside Buy Credits, in the app. A place that sells no voucher and takes no bookings draws no row. Premier is a pink chip with dark words in the facts row.
- **What opens the app.** Like, Reserve, Prepay and Credits wear no mark and no "Opens in the Mesita app" line (the web passes no `PlaceActions.needsApp`). Reserve and Like open their app modal (`openAppDialog`). Prepay and Credits leave for that place's vouchers at app.mesita.ai, where the customer signs in first (MESITA-8148, [The frame](frame.md#the-app-modals)). The place cards' buttons do the same. A place has no Reserve or Offers address of its own: `/place/<slug>/reserve` is this site's 404.
- **The More menu** (`PlaceMoreMenu.tsx`), Mesita places only: the place's name, then always two separate rows (Claim with a grey shop tile, Upgrade with an amber crown tile, each a chevron) and a grey Cancel; upgrading and claiming are different things: **Upgrade to Premier** opens the place's [Upgrade page](#the-upgrade-page); **Claim this business** opens Mesita Business in a new tab (`NEXT_PUBLIC_BUSINESS_URL`, else `business.mesita.ai`). The web has no session, so the place read's `can_upgrade` is not used here. A Google-only place has no More.

## The Upgrade page

`/place/<slug>/upgrade` (`place/PlaceUpgradePage.tsx`) sells one year of Mesita Premier for the place on Stripe Checkout with **no sign-in**, for any place, claimed or not, to anyone. It is the second thing a visitor can finish on the web, after [Add a place](add-a-place.md), and it works the same way: the server prices everything and the web never sends an amount, a tier or a kind. It opens from the More menu; opened from a place modal it stays in the modal, and Stripe returns to the address itself, a full screen below `md`. The page is not indexed.

- **What it shows**, all from `consumer-premier-anonymous-get`, in the Design canvas's look: a black hero with a crown tag, Mesita Premier, the lead "Show this place more on Mesita." and "Anyone can buy this for it. No account needed."; under it the price from Admin › Pricing, large, "for one year", and "Shows up higher, with a Premier tag on Home and the Map" as a black check; when the place already has Premier, "This place has Premier until \<date>. One more year, after the current one."
- **Every place, claimed or not:** a black **Continue · US$X** button, the Stripe line, the no-refund line (Admin › Pricing' in English and Spanish) and the terms: one year, charged once by Stripe in US dollars, nothing renews, bought days start after the days running. Continue calls `consumer-premier-anonymous-start` with the place and the page's own address, and opens Checkout in the same tab.
- **Already upgraded:** a claimed place with Premier running opens on one short state instead: "This place is already upgraded", until when, what Premier gives, and, while the server sells one more year, a **Buy one more year** link that opens the page above. Back from Stripe the full page shows.
- **Not for sale now:** a pack the server refuses shows one line and no button: a payment already open for the place, one more year already queued, or "Not for sale here now."
- **Back from Stripe** with `?refill=<session>`: the id leaves the address at once and the page asks the read with `session_id`, again every 2.5 s for up to 20 s while the purchase is still open. A green card says "Paid. Thank you" and "\<place> has Premier until \<date>.", or that the Checkout expired and nothing was charged, or that the payment was refunded. A cancelled Checkout returns to the plain page.
- **A failed read** says plans can't be shown right now, with Try again. A refused start shows its line under the button.

The two calls go past the anonymous gate through `invokeAddEF`, like Add a place's ([Add a place](add-a-place.md#why-these-calls-skip-the-gate)). What the server does with them is [One-time purchases](../premier/purchases.md#with-no-sign-in).

## The Social tab

The place's Social tab (`components/guest/home/SocialPlaceList.tsx`, passed as the package's `renderSocial`) lists who viewed and liked this place, through `consumer-activity-list` with `place_id`. It shows what the server sends anyone without an account: every person is "Guest" with their age on their sex's colour, never a photo or a handle, and the time cut to its day ("3d"); a Private member's like is "A private user". The words are "views" and "likes", never "visits". **Show more** reads the next page (paged by `shown`, how many rows the list already holds); there is no Realtime and no timer. With nobody yet it shows the package's "No activity here". A person's face and name open `/consumer-app`. What Social is is [Social](../social/README.md).

## Counts

`place/track.ts`. Both are fire-and-forget: a count that fails is never the visitor's problem.

- **A share open.** A share link's `?s=<code>` (eight lower-case letters and digits) leaves the address at once and is counted once through `consumer-share-open-track`, with a random per-browser visitor id. No cookie.
- **A click** (kind `viewed`). `consumer-activity-track` `{ kind: "viewed", place_id, anonymous_id }` with a random per-tab id, Mesita places only. The anonymous gate lets only `viewed` through for a visitor; `ef-caller-acl.test.ts` checks it still does.

## The link card and the tab title

The card a chat shows for a shared place, its picture, words, fallback and cache, is [Link previews › A place](../links/previews.md#a-place). The tab names the place on a card-opened place too, and on its Contact and menu pages (`placeTitleMetadata` in `lib/place-metadata.ts`). The place's canonical address and structured data are [Search engines](seo.md).

## Behind a pasted address

From `md` a pasted place (a reload, a shared link) draws as the same centred modal over **Discover's map**; while it loads, its skeleton sits in that modal over the map, never a full page (`components/guest/search/DiscoverScreen.tsx`, the screen `/discover` draws), as when it opens from the map. Closing the modal goes back in history, or to Discover on a link opened in a fresh tab.

## The switch off

`src/proxy.ts` answers `/place/*` with the "Open Mesita" page, so a shared place link still opens in the app ([What the guest web is](overview.md#the-switch-guest_web)).
