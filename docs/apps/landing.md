# C. The landing

`apps/web-landing` is one Vercel project that answers both [mesita.ai](http://mesita.ai) and [landing.mesita.ai](http://landing.mesita.ai). No sign-in, ever, and no writes but the two anonymous counters a place sends (a view and a share open, [C1](landing-place.md), MESITA-6454).

**After wave J (MESITA-6431, Pato 2026-12-08)** it is also the browse-only guest web: `/` is Home, then Search, a place (`/place/<id>`), Sign in and About; the menu is Home · Search · Sign in · About, and About wears the Mesita mark. The landing described below moves to `/about`. `/app` is the one Get the app page the QR and store buttons point at; a gift link `mesita.ai/g/<token>` shows a read-only card (`consumer-gift-preview-get`). It reads guest data only through `consumer-*` read functions with the publishable key, never a session; every action (like, reserve, buy, pay, gift) opens the app. The look is the phone app's. Every guest-web page sits behind `GUEST_WEB`, off in production until J10 (MESITA-6442); switching it off is the rollback. J3 (MESITA-6435) built the frame, `/about` and `/app`, and J4 (MESITA-6436) Home; see the last sections.

The landing is written to 🦚 Main (MESITA-3106): a badge says it is launching in Monterrey, "Open Mesita" links `mesita.ai` and "Claim your place" links `business.mesita.ai`.

- **Home** (`/`; `/about` after wave J) — one page, top to bottom: it says what 🦚 Main says, section by section, and nothing on it says Soon (MESITA-4994, Pato 2026-11-26: "landing page must say the shit notion says. don't mention soon for anything."; design review that day, seven decisions). Main's own sentences, trimmed of what only matters inside Mesita; only Main's pitch sections are public (§2, §3, §4, §5, §7, §8), never §1, §6, §9–§18 or a "Not decided" line. Top to bottom: a sticky bar with five anchors (Guests · Restaurants · Modules · Offers · Pricing), a quiet Open Mesita and a filled **Claim your place**, which leads everywhere on the page; the hero, Main §2: "The app for going out.", Main's two-sides sentence, then the catalog paragraph (listed before it signs up, claim free, Premier shows it higher, Promoted label), with a place card drawn in code and a floating Premier chip that reads Max · Promoted · Shows up highest (MESITA-6389, was 5X · marked Ad; Premier's solution row says Pro shows up higher and Max highest, no multiplier); **Consumer Solutions** (§3), one card of four rows; **Restaurant Solutions** (§4, `#restaurants`), one card of two rows, More Customers and Prepaid Sales (MESITA-6415), opening with the one-line restaurant pitch (MESITA-4604); **Restaurant Modules** (§5, `#modules`), the eight modules as one card of rows in two columns on desktop, one on a phone, never a tile grid; **Voucher Offers** (§7, `#offers`), a table of Small, Medium and Big, no Welcome (MESITA-6212) (who, pay, ready now, bonus in 3 hours) and three rules; **Pricing** (§8), one table: restaurants Free, Pro US\$99 a year, Max US\$999 a year, the 5% Payments fee; guests Free (10 reservation requests a month) and Mesita One US\$1 a month (30); a closing door per side, the restaurant door first; and a footer. One row follows a newer decision instead of Main: Checkout is led by the waiter (2026-11-24). VIP Customers left the landing with VIP (MESITA-5446). One font family, Inter, headings included; the Fraunces serif is gone. On a phone every table folds its third column under the row's name (MESITA-4992). The share card says "The app for going out." The lists live in `components/landing/solutions.ts`: rename a product on Main first, then there. A test fails if `/`, `/terms` or `/privacy` names a retired product (Wallet, Diamond, membership, cashback, tickets, tips) or links a deleted staff host. The share card is `opengraph-image.tsx`, drawn at build time.
- **Terms** (`/terms`) and **Privacy** (`/privacy`) — the legal pages Settings › Support links to. Both open on a banner saying they are an unreviewed draft, not a contract. They cover sign-in, the profile, location and what a booking tells the place, paying ahead and credits, and Premier: Terms says a Premier place is always marked "Promoted", which means it is a paid placement (MESITA-6423; it said "marked as an ad" before MESITA-6389 renamed the label).
- `sitemap.ts` and `robots.ts` describe the site; every public URL is the bare `mesita.ai`, never `www`.

## The guest web's plumbing (MESITA-6434)

Wave J (MESITA-6431) brings the browse-only guest web into this app; J2 laid the pipes and changed nothing a visitor sees.

- **Reads.** `src/lib/supabase/` makes a client from `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (set on the Vercel project, every environment) and never keeps, reads or refreshes a session. `src/lib/api/_invoke.ts` is the one caller: it asks `@mesita/place-profile/lib/anonymous-gate` first, as an anonymous viewer with no session, so an open read goes out, a quiet one is answered without a call, and an action opens `/app` (`src/lib/anonymous.ts`), never a sign-in card. The CSP's `connect-src` names the Supabase project origin and nothing wider.
- **Who may be called.** `consumer-*` functions have two callers, `mobile` and `web-landing` (`ef-caller-acl.test.ts`), and the landing may name only the functions the gate marks open or quiet; anything else fails that test.
- **The switch.** `GUEST_WEB` (server only, read in `src/lib/guest-web.ts`): `on` shows the guest web, anything else keeps `/` the landing and every old guest address the "Open Mesita" page. It stays off until J10; switching it off is the rollback.
- **One host.** `metadataBase`, `sitemap.ts` and `robots.ts` say `https://mesita.ai`; `landing.mesita.ai` keeps answering, because Stripe returns and the phone's terms links use it.
- **Builds.** The Vercel `ignoreCommand` and the `web-landing` CI filter also watch `packages/place-profile/**`.

## The guest web's frame (MESITA-6435)

J3 built the empty frame every guest page fills, all of it behind `GUEST_WEB`.

- **Where.** The route group `src/app/(guest)/`: its `layout.tsx` calls `notFound()` while the switch is off, so `/about` and `/app` answer 404 exactly as before, and draws `GuestShell` while it is on. The layout reads the request's `Accept-Language`, so every guest page renders per request; Vercel binds env vars to a deployment, so switching `GUEST_WEB` on or off takes a redeploy.
- **The frame.** `src/components/guest/`: from `lg` (1024px) up, three columns, the side menu (240px: the wordmark, Home · Search · Sign in · About, Get the app pinned at the bottom), the page, and the right column (380px). Below `lg`, one column: a 56px header (the wordmark, a Get the app button) and the bottom bar Home · Search · Sign in · About, which navigates on finger-down as the old guest web's did. Home wears lucide's House and About the Mesita mark. The tablet's icon menu is J10's.
- **The right column** is the place column (J5 fills it); with nothing selected it shows Get the app, a QR to `https://mesita.ai/app` (`qrcode.react`). On `/app` it stays empty.
- **Get the app** shows in four places only: the menu's button, the empty right column, the phone header's button (hidden on `/app`) and `/app`.
- **`/app`** (Sign in) says the app is coming, with the QR and two inert store buttons (`aria-disabled`, no link) until J11 (MESITA-6443). **`/about`** is the landing's sections without its `Nav`, in the centre column, its footer's section links pointing into `/about`. With the switch on, `/` is Home (below); off, it is still the landing.
- **`/sign`.** With the switch on, `sign` leaves the guest roots (`lib/app-return.ts`) and the `(guest)/[...path]` page answers `/sign` with a 307 to `/app`; off, it still offers the app.
- **Routes and words.** `components/guest/routes.ts` is the one route table (imported from the old guest web's, open rows only); `src/i18n/` carries `en`, `es-MX` and `pt-BR` catalogs of the shell's keys only (`guest.nav`, `guest.getApp`, `guest.app`). The language is the device's: `Accept-Language` on the server, then the browser's list; there is no picker and nothing is saved.
- **`sitemap.ts`** lists `/about` and `/app` in both switch states; `legal-routes.test.ts` skips `(group)` folders when it walks `src/app`.

## Home on the web (MESITA-6436)

J4 put the phone app's Home in the guest frame, behind `GUEST_WEB` like every guest page. Off, `/` is the landing, still prerendered static, and `/home/*` answers the old "Open Mesita" page (`proxy.ts`, MESITA-6439).

- **Addresses.** `/` and `/home/nearby` open on Nearby, `/home/popular` on Popular; a lens tap swaps the address in place (`history.replaceState`), and `?row=<family>` opens one family. `/` draws the frame itself (`app/page.tsx`: it cannot sit in the `(guest)` group beside the landing) and reads the request only when the switch is on; the lenses live in `app/(guest)/home/`. With the switch on, `home` leaves the guest roots in `lib/app-return.ts`, and `routes.ts` lights the Home tab on both lenses.
- **The screen.** `src/components/guest/home/`, cut from the old guest web's Home and checked against the phone (`apps/mobile` discovery), which wins: a 56px band with the location box, the Nearby · Popular · Social bar (Social is J8's, [C1.4](landing-social.md)), the families strip (Menu, All, then the families; the pictures are the phone's, in `public/families/`), then the cards. Two columns once the centre column is 720px wide (a container query on the list, not the window), one below. Touch pull-to-reload stays; the computer's wheel reload does not.
- **The card** is the phone's: photo square, name, facts, the like bar, Reserve (red) and **Buy Credits** (green, the phone's word, not the old web's "Offers"), then Like and Share; buttons 32px tall with 14px corners, the card's outer corners 22px, the Premier pill says Promoted. Like, Reserve, Buy Credits and the "Not on Mesita yet?" row after each batch wear a small phone mark and open `/app`. Share is the web's: the browser's share sheet, else the link is copied (`https://mesita.ai/place/<slug>`). The card opens `/place/<slug>` (J5).
- **Where Home looks from.** Three choices, kept on the device (`localStorage` `mesita:guest-location`, `lib/active-location.ts`): **Distrito Tec** (25.6514, -100.2895), where every visitor starts; **Current location**, the browser's fix, asked only when the visitor taps it; and **Pick on map**, a pin step on the Maps JavaScript API (`@vis.gl/react-google-maps`, key `NEXT_PUBLIC_GMP_KEY`; with no key the map says it did not load). There is no search and no street name: `consumer-places-suggest` and `consumer-geocode-reverse` are quiet for a visitor, so a pin reads "Pinned spot". Distance on a card is measured from that point.
- **Calls.**

| Function | Gate | What Home does with it |
| --- | --- | --- |
| `consumer-catalog-list` | open | Ranks once per lens × family (`rankMode` nearby or popular, a seed per mode, pools keyed `anon`), then fills the next batch by id as the list scrolls. |
| `consumer-premier-ad-record` | open | Counts a Premier card's view and tap, as the old web did. |
| `consumer-event-track` | quiet | Not called: no new tracking on the web. |

- **CSP.** `script-src` and `connect-src` add `https://maps.googleapis.com`, `style-src` adds `https://fonts.googleapis.com` and `font-src` `https://fonts.gstatic.com`, for the pin step's map.
- **Words.** The `home.*` keys in all three catalogs; Reserve and Buy Credits stay English everywhere, as on the phone.

## A place (MESITA-6437)

J5 brought a place to the guest web: [C1. A place on the web](landing-place.md).

## Search on the web (MESITA-6438)

J6 brought back `/search`, the map and its results: [C1.2 Search on the web](landing-search.md).

## Shared links (MESITA-6439)

J7 answers the links the phone shares, a gift at `/g/<token>` and every app-only address: [C1.3 Shared links on the web](landing-links.md).

## Home › Social (MESITA-6440)

J8 gave Home its third lens, Social, and the place screen its Social tab: [C1.4 Home › Social on the web](landing-social.md).

## Google can find places (MESITA-6441)

J9 tells search engines what the guest web is. Everything about places is behind `GUEST_WEB`; with the switch off, the sitemap and robots.txt are what they were.

- **One host.** `src/lib/site.ts` holds `SITE_URL`, `https://mesita.ai`, in both switch states; the sitemap, robots.txt, canonicals and structured data all use it.
- **The sitemap** (`src/app/sitemap.ts`, rebuilt at most once a day). Static pages come from `src/lib/sitemap-static.ts`: `/`, `/about`, `/home/nearby`, `/home/popular`, `/home/social`, `/search`, `/app`, `/terms`, `/privacy`, in both switch states (before launch an entry that 404s is harmless). With the switch on, `src/lib/sitemap-places.ts` adds one `/place/<slug>` per place, its `lastModified` being the place's `enriched_at` (left out when empty). It asks `consumer-catalog-list` for one rank from a fixed point in Monterrey (the function ranks every ready place, no row cap) and then `fill`s the rest of `order` in chunks of 100; no backend was built for it. A place with no slug or a slug that is a route word is skipped. Any failure logs and leaves only the static pages. `consumer-catalog-list` is `verify_jwt = true`, so the server call works only while `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` is a JWT (the legacy anon key); an `sb_publishable_` key is refused at the gateway and the sitemap falls back to the static pages.
- **One address per place.** A place's canonical address is `/place/<slug>`. The id form, or any other spelling of the slug, answers with a permanent redirect there and keeps the query string, so a share link's `?s=` is still counted. `generateMetadata` sets `alternates.canonical` to `/place/<slug>` with no query. Cards link to the slug when they have one. `places.slug` is unique (`places_slug_key`).
- **Structured data.** The place page renders one `<script type="application/ld+json">` from `src/lib/place-jsonld.ts`, a pure function of the raw `consumer-place-get` row and the `PlaceDetail`: `@type` Restaurant, CafeOrCoffeeShop, BarOrPub or Bakery from `google_types` (first match in Google's order), else LocalBusiness; `name`; `url` (the canonical); `address` (PostalAddress: street address and city, no country); `geo` when lat and lng exist; `openingHoursSpecification` from the stored weekly `hours` (a closed day has no row, an unparsable range is dropped, an overnight range keeps its early close); `priceRange` (the stored range, else `$` × price level); `image` (the first three photos); `telephone` when stored. Never `aggregateRating` or `review`: Google's stars are Google's. Every `<` is escaped.
- **robots.txt** (`src/app/robots.ts`). Switch on: allow `/`, disallow `/g/`, `/app/return`, and the app-only roots (every root of `lib/app-return.ts` GUEST_ROOTS the web does not draw: `/pay/`, `/wallet/`, `/me`, `/reserve`, `/reservation`, `/reservations`, `/saved`, `/sign`); the sitemap is `https://mesita.ai/sitemap.xml`. Switch off: allow `/`, the same sitemap line.
- **Private pages.** `next.config.ts` sends `X-Robots-Tag: noindex, nofollow` on `/g/*` and `/app/return` in both switch states, and the gift page's metadata says `robots: noindex, nofollow`. Because robots.txt also disallows `/g/`, a crawler never reads that noindex; a linked token URL could still be listed by address alone, without its content.
- **Search Console.** Verifying `mesita.ai` and submitting `/sitemap.xml` is a console step on Pato's Google account, done when the switch goes on (J10).
