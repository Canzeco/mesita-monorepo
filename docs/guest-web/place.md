# C1. A place on the web

A place on mesita.ai, in `apps/web-landing`, behind `GUEST_WEB` like every guest page ([C. The landing](overview.md) has the frame).

## One address per place

`/place/<slug>` is the address the phone's Share sends. The id form and any other spelling answer a permanent redirect there, with the query kept so `?s=` is still counted ([C1.5](seo.md)).

`src/lib/load-place.ts` reads the place once per request (`readPlaceRecordOnce`, React `cache()`), on the server, through `consumer-place-get` with the publishable key and no cookie, then maps it with `placeRowToDetail`.

- An empty or reserved id (`search`, `place`, `google`…) redirects to `/`.
- A 404 redirects to `/?gone=<id>`, where `PlaceGoneNotice` says the place is gone.
- Any other failure is `place/error.tsx` (Back, Try again).
- A stray `%` in the address is read as text, never a 500.

## Where it draws

- **From `md`:** the centred white modal over a dark scrim (`overlay/SlideOverShell.tsx`). A card is a link to `/place/<slug>`; the `@place` parallel slot of `(guest)/layout.tsx` intercepts it (`@place/(.)place/[id]`) and draws the place over the page, which stays. A pasted address draws Home's grid with the place over it (`PlacePage`). Contact and Menu opened from the modal stay in it; a Contact or Menu address opened directly is a full screen.
- **Below `md`:** every place screen is a `PlaceLayer`, a full screen over the shell with Back (history, else Home). The bottom bar is under it.
- From `/`, which `app/page.tsx` draws outside the group, a card is a plain link (a full load), because a soft navigation would leave the centre empty.
- **The menu's lit tab** (`use-lit-tab.ts`, in the top bar from `md`): a place opened over Search keeps Search lit; any other place lights Home.

## The screen

The screen is `@mesita/place-profile`'s `PlaceProfile`, read-only, with the web's buttons (`components/guest/place/place-actions.tsx`).

- **The top row** is four tiles: Like · Maps · Contact · Share.
  - Share uses the OS sheet, else copies. It carries no share code and counts nothing.
  - Maps asks first, then opens Google Maps.
  - Contact opens `/place/<id>/contact`, the phone's rows.
- **A menu** opens `/place/<id>/menu/<n>`: an image or a PDF is drawn here with pdf.js, a Drive menu in Google's frame. A PDF on a host outside Mesita storage is not fetched; it shows "open in a new tab".
- **The action row** is Reserve · Buy Credits · Bid Credits (red, green, blue). Bid Credits shows only where the place read's `bids` is true. A place with none of the three draws no row.
- **What opens the app.** Like, Reserve, Buy Credits, Bid Credits and Credits open `/app` and wear a small phone mark, with one line under the action row: "Opens in the Mesita app" (the package's optional `PlaceActions.needsApp`). The old `/place/<id>/{reserve,offers,upgrade}` stubs were deleted (MESITA-6709): nothing linked them.
- **The dots** (`PlaceMoreMenu.tsx`), Mesita places only: Upgrade (opens `/app`; shown where `can_upgrade` is not false), Claim this business (opens Mesita Business: `NEXT_PUBLIC_BUSINESS_URL`, else business.mesita.ai), Cancel.

## Counts

These two counters are the guest web's only writes. Every other write, and every action, opens the app.

- **A share open.** A share link's `?s=<code>` leaves the address and is counted once (`consumer-share-open-track`, a per-browser visitor id, no cookie).
- **A view.** `consumer-activity-track` `{kind: "viewed", place_id, anonymous_id}` with a per-tab id, Mesita places only. The anonymous gate passes only `viewed` for a visitor, and `ef-caller-acl.test.ts` checks it still does.

## The link card

`generateMetadata` gives the place's name, its line (★ rating · price · family · zone) and `/og/place/<slug>.jpg`, drawn by next/og and turned into a JPEG through `sharp` so WhatsApp keeps it. A gone place or one with no photo gets the landing's `/opengraph-image`. The tab names the place on a card-opened place too (`lib/place-metadata.ts`), and on its Contact and menu pages (`placeTitleMetadata`). The image is not behind the switch.

## The switch off

`src/proxy.ts` answers `/place/*` with the "Open Mesita" page, so shared links still work. It reads `GUEST_WEB` per request.
