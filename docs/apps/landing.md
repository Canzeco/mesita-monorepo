# C. The landing

`apps/web-landing` is one Vercel project that answers both [mesita.ai](http://mesita.ai) and [landing.mesita.ai](http://landing.mesita.ai). No sign-in, ever, and no writes but the two anonymous counters a place sends (a view and a share open, [C1](landing-place.md), MESITA-6454).

**After wave J (MESITA-6431, Pato 2026-12-08)** it is also the guest web, browse-only but for Add a place: `/` is Home, Search, a place (`/place/<id>`), App and About; the menu is Home · Search · App since MESITA-6485 (Pato 2026-12-09: "not sign in, but app"), and About is opened from App. The landing described below moves to `/about`. `/app` lists every Mesita app and is the page the QR points at; a gift link `mesita.ai/g/<token>` shows a read-only card (`consumer-gift-preview-get`). It reads guest data only through `consumer-*` read functions with the publishable key; every action (like, reserve, buy, pay, gift) opens the app. Add a place is the one door that signs in: the phone's SMS code, then the phone's own add-place calls with that session (MESITA-6500, Reads below). The look is the phone app's. Every guest-web page sits behind `GUEST_WEB`, off in production until J10 (MESITA-6442) turns it on; switching it off is the rollback. J3 (MESITA-6435) built the frame, `/about` and `/app`, J4 (MESITA-6436) Home, and J10 the tablet.

The landing is written to 🦚 Main (MESITA-3106): a badge says it is launching in Monterrey, "Open Mesita" links `mesita.ai` and "Claim your place" links `business.mesita.ai`.

- **Home** (`/`; `/about` after wave J) — one page, top to bottom: it says what 🦚 Main says, section by section, and nothing on it says Soon (MESITA-4994, Pato 2026-11-26: "landing page must say the shit notion says. don't mention soon for anything."; design review that day, seven decisions). Main's own sentences, trimmed of what only matters inside Mesita; only Main's pitch sections are public (§2, §3, §4, §5, §7, §8), never §1, §6, §9–§18 or a "Not decided" line. Top to bottom: a sticky bar with five anchors (Guests · Restaurants · Modules · Offers · Pricing), a quiet Open Mesita and a filled **Claim your place**, which leads everywhere; the hero, Main §2: "The app for going out.", Main's two-sides sentence, then the catalog paragraph (listed before it signs up, claim free, Premier shows it higher, Promoted label), with a place card drawn in code and a floating Premier chip that reads Max · Promoted · Shows up highest (MESITA-6389, was 5X · marked Ad; Premier's solution row says Pro shows up higher and Max highest, no multiplier); **Consumer Solutions** (§3), three rows: Global Discovery · Reservations Agent · Discount Credits (MESITA-6561); **Restaurant Solutions** (§4, `#restaurants`), one card of two rows, More Customers and Prepaid Sales (MESITA-6415), opening with the one-line restaurant pitch (MESITA-4604); **Restaurant Modules** (§5, `#modules`), the eight modules as one card of rows in two columns on desktop, one on a phone, never a tile grid; **Voucher Offers** (§7, `#offers`), a table of Small, Medium and Big, no Welcome (MESITA-6212) (who, pay, ready now, bonus in 3 hours) and three rules; **Pricing** (§8), one table: restaurants Free, Pro US\$100 a year, Max US\$1,000 a year, the 5% Payments fee; guests Free (3 requests a month) and Mesita One US\$1 a month (10); a closing door per side, the restaurant door first; and a footer. One row follows a newer decision instead of Main: Checkout is led by the waiter (2026-11-24): the waiter's scan of the guest's QR opens the bill, and no code is named, in English or Spanish, nor in the Terms (MESITA-6523). VIP Customers left the landing with VIP (MESITA-5446). One font family, Inter, headings included; the Fraunces serif is gone. On a phone every table folds its third column under the row's name (MESITA-4992). The lists live in `components/landing/solutions.ts`: rename a product on Main first, then there. A test fails if `/`, `/terms` or `/privacy` names a retired product (Wallet, Diamond, membership, cashback, tickets, tips) or links a deleted staff host. The share card, "The app for going out.", is `opengraph-image.tsx`, drawn at build time.
- `/pricing`: [C1.7](landing-pricing.md).
- **Terms** (`/terms`) and **Privacy** (`/privacy`) — the legal pages Settings › Support links to. Both open on a banner saying they are an unreviewed draft, not a contract. They cover sign-in, the profile, location and what a booking tells the place, paying ahead and credits, and Premier: Terms says a Premier place is always marked "Promoted", which means it is a paid placement (MESITA-6423; it said "marked as an ad" before MESITA-6389 renamed the label).
- `sitemap.ts` and `robots.ts` describe the site; every public URL is the bare `mesita.ai`, never `www`.

## The guest web's plumbing (MESITA-6434)

Wave J (MESITA-6431) brings the guest web into this app; J2 laid the pipes and changed nothing a visitor sees.

- **Reads.** `src/lib/supabase/` makes a client from `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (set on the Vercel project, every environment) and never keeps, reads or refreshes a session. The one exception is Add a place (MESITA-6500): `src/lib/supabase/session.ts` keeps the guest's own session (supabase-js, localStorage key `mesita-web-guest`) after the phone app's SMS code, and only `src/lib/api/add-place.ts` sends it, through `invokeSignedEF`, to the phone's add-place calls (`consumer-phone-signin`, `consumer-places-suggest`, `consumer-place-create-get`, `consumer-place-create-start`, `consumer-place-create`; `ef-caller-acl.test.ts` lists them). `src/lib/api/_invoke.ts` is the one caller: it asks `@mesita/place-profile/lib/anonymous-gate` first, as an anonymous viewer with no session, so an open read goes out, a quiet one is answered without a call, and an action opens `/app` (`src/lib/anonymous.ts`), never a sign-in card. The CSP's `connect-src` names the Supabase project origin and nothing wider.
- **Who may be called.** `consumer-*` functions have two callers, `mobile` and `web-landing` (`ef-caller-acl.test.ts`), and the landing may name only the functions the gate marks open or quiet; anything else fails that test.
- **The switch.** `GUEST_WEB` (server only, read in `src/lib/guest-web.ts`): `on` shows the guest web, anything else keeps `/` the landing and every old guest address the "Open Mesita" page.
- **One host.** `metadataBase`, `sitemap.ts` and `robots.ts` say `https://mesita.ai`; `landing.mesita.ai` keeps answering, because Stripe returns and the phone's terms links use it.
- **Builds.** The Vercel `ignoreCommand` and the `web-landing` CI filter also watch `packages/place-profile/**`.

## The guest web's frame (MESITA-6435)

J3 built the empty frame every guest page fills, all of it behind `GUEST_WEB`.

- **Where.** The route group `src/app/(guest)/`: its `layout.tsx` calls `notFound()` while the switch is off, so `/about` and `/app` answer 404 exactly as before, and draws `GuestShell` while it is on. The layout reads the request's `Accept-Language`, so every guest page renders per request; Vercel binds env vars to a deployment, so switching `GUEST_WEB` on or off takes a redeploy.
- **The frame.** `src/components/guest/`: from `md` (768px) up, a dark side menu down the window's left (`shell/SideNav.tsx`, 240px, MESITA-6563, Round 4 of the design canvas, Pato 2026-12-10: "BUILD THE DESIGN"; it replaced MESITA-6480's 64px top band): the wordmark, then Home, Search, Add (opens the one Add a place dialog; "Add a place" until Pato, 2026-12-10: "just use word add") and Business (a storefront mark, the restaurants page at `/about`), each an icon and its word, the lit one a soft white fill; Get the app (to `/app`) a white button at its foot. The `.guest-dark` class in `globals.css` turns the guest tokens inside it to ink and paper; the phone's header row wears it too. The guest layout sets `theme-color` to the same ink (`GUEST_INK`). Beside it the page at full height. Below `md`, one column copying the phone app (MESITA-6485): the page draws its own header and the bottom bar Home · Search · App. Phone or wide is CSS breakpoints alone, never a script.
- **A place** opened from a card, or a pasted `/place/<id>`, is from `md` a white panel centred over a dark scrim (`overlay/SlideOverShell.tsx`, MESITA-6563; Pato: "a modal centered … dark in order to not move the map", "Keep it white"): 440px wide, up to 880px tall, rounded, over Home's grid or Search's map, which never move; the scrim, Escape or the place's Back closes it. `RightColumn` draws no box any more (MESITA-6504's floating panel and MESITA-6442's tablet slide-over are gone).
- **`/app`** (the App tab, `AppDownload.tsx`, MESITA-6485) lists every Mesita app in three groups of rows: for guests, Mesita for iPhone and for Android, both "Soon" and inert (`aria-disabled`, no link) until J11 (MESITA-6443); for places, Mesita Business (`business.mesita.ai`), Mesita Service (`service.mesita.ai`) and Add your place (Business); then About Mesita, Terms and Privacy. From `md` a QR to `https://mesita.ai/app` (`qrcode.react`) sits beside the list. **`/about`** is the side menu's Business: since MESITA-6567 (Pato 2026-12-10: "THIS IS FOR BUSINESSES. Instant Liquidity that Comes with Future Customers. THAT IS THE VALUE PROPOSITION.") a page for restaurants, not the landing (`components/guest/business/BusinessPage.tsx`, Round 4 of the design canvas, languages: C1.6): white and ink, a sticky band (How it works · Solutions · Modules · Pricing, then Open Mesita and Claim your place); the hero, "Instant liquidity that comes with future customers.", Claim your place and See pricing, beside three numbered steps (a guest pays ahead, 95% lands in the place's own Stripe account, they come back to eat it); Restaurant Solutions and the eight Restaurant Modules as one card of rows each, their words from `components/landing/solutions.ts`; the restaurant pricing table (Free, Pro, Max from `lib/platform-prices.ts`, the 5% Payments fee); a dark Claim close; Terms and Privacy. With the switch on, `/` is Home (below); off, it is still the landing.
- **`/sign`.** With the switch on, `sign` leaves the guest roots (`lib/app-return.ts`) and the `(guest)/[...path]` page answers `/sign` with a 307 to `/app`; off, it still offers the app.
- **Routes and words.** `components/guest/routes.ts` is the one route table (imported from the old guest web's, open rows only); `src/i18n/` carries `en`, `es-MX` and `pt-BR` catalogs of the shell's keys only (`guest.nav`, `guest.getApp.qr`, `guest.apps`). The language is the device's: `Accept-Language` on the server, then the browser's list; there is no picker and nothing is saved.
- **`sitemap.ts`** lists `/about` and `/app` in both switch states; `legal-routes.test.ts` skips `(group)` folders when it walks `src/app`.

## Home on the web (MESITA-6436, MESITA-6480)

Home's screen, its grid and card, where it looks from and its calls: [C1.1 Home on the web](landing-home.md).

## A place (MESITA-6437)

J5 brought a place to the guest web: [C1. A place on the web](landing-place.md).

## Search on the web (MESITA-6438)

J6 brought back `/search`, the map and its results: [C1.2 Search on the web](landing-search.md).

## Shared links (MESITA-6439)

J7 answers the links the phone shares, a gift at `/g/<token>` and every app-only address: [C1.3 Shared links on the web](landing-links.md).

## Home › Social (MESITA-6440)

J8 gave Home its third lens, Social, and the place screen its Social tab: [C1.4 Home › Social on the web](landing-social.md).

## Google can find places (MESITA-6441)

J9 tells search engines what the guest web is: the sitemap, one address per place, structured data, robots.txt and noindex: [C1.5 Google can find places](landing-seo.md).

## The tablet, and the switch (MESITA-6442)

J10 gave the guest web its tablet, the place sliding over the feed (the icon rail it added gave way to the top menu, MESITA-6480) ([C1. A place on the web](landing-place.md#the-tablet-mesita-6442)), and turns it on: `GUEST_WEB=on` in production, after a walk at 375, 834 and 1440px. Switching it, and the walk's fixes: [C1.6](landing-polish.md).
