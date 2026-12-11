# C. The landing

`apps/web-landing` is one Vercel project that answers both [mesita.ai](http://mesita.ai) and [landing.mesita.ai](http://landing.mesita.ai). It is the guest web: Discover (Home and Search merged, MESITA-6683), a place, the App page and Mesita Business, in the phone app's look. It is browse-only. A visitor never signs in, and the only writes are two anonymous counters a place sends, a view and a share open ([C1](place.md)). Every action (like, reserve, buy, pay, gift) opens the app.

## The switch

`GUEST_WEB` is a server-only env value read in `src/lib/guest-web.ts`: `on` shows the guest web, anything else shows the older landing page at `/` and answers every guest address with an "Open Mesita" page. It is `on` in production; switching it off is the rollback ([C1.6](polish.md)).

## The pages

| Address | What it is |
| --- | --- |
| `/` | Discover, the map and its places ([C1.2](search.md)); `/search` and the old `/home/*` addresses are 308s to it |
| `/search` | The map and its list ([C1.2](search.md)) |
| `/place/<slug>` | A place ([C1](place.md)) |
| `/app` | Consumers: the app, four value propositions, the QR; the page a QR points at |
| `/referrals` | Referrals: the deal and the app |
| `/business` | Mesita Business, the pitch to places; `/about` is a 308 to it |
| `/create` | Create a place: one big field, results and payment on the page |
| `/g/<token>`, `/r/<CODE>`, app-only addresses | Shared links ([C1.3](links.md)) |
| `/pricing` | Plans and prices ([C1.7](../pricing/plans-and-prices-page.md)) |
| `/terms`, `/privacy` | The legal pages |

`/pricing`, `/terms`, `/privacy` and `/app/return` sit outside the `(guest)` route group, so they answer whatever the switch says.

## The plumbing

- **Reads.** `src/lib/supabase/` makes a client from `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` and never keeps, reads or refreshes a session. `src/lib/api/_invoke.ts` is the one caller. It asks `@mesita/place-profile/lib/anonymous-gate` first, as an anonymous viewer: an open read goes out, a quiet one is answered without a call, and an action opens `/app` (`src/lib/anonymous.ts`), never a sign-in card.
- **Add a place keeps no session either.** `src/lib/api/add-place.ts` sends the publishable key alone, through `invokeAddEF` (past the anonymous gate), to `consumer-places-suggest` (the place search; the gate answers it with an empty list, which keeps Search on stored places, so Add a place must skip the gate, MESITA-6635), `consumer-place-create-anonymous-get` (the price, and the payment back from Stripe, `?place_create=<row>`, polled until the place exists or is cancelled) and `consumer-place-create-anonymous-start` (Stripe Checkout for the place only, at the signed start's price). The place is claimed later, from Mesita Business.
- **Who may be called.** The landing may name only the `consumer-*` functions the gate marks open or quiet, plus the two anonymous add-place calls (`WEB_ANONYMOUS_ADD`). `ef-caller-acl.test.ts` fails on anything else.
- **One host.** `metadataBase`, `sitemap.ts` and `robots.ts` say `https://mesita.ai`, never `www`. `landing.mesita.ai` keeps answering, because Stripe returns and the phone's terms links use it.
- **Builds.** The Vercel `ignoreCommand` and the `web-landing` CI filter also watch `packages/place-profile/**`.
- **Headers.** The CSP names the Supabase project origin and the Google origins the map and menus need ([C2](../operations/security-headers.md)).

## The frame

Every guest page lives in the route group `src/app/(guest)/`. Its `layout.tsx` calls `notFound()` while the switch is off and draws `GuestShell` while it is on. The layout reads the request's `Accept-Language`, so every guest page renders per request. `/` is drawn by `app/page.tsx`, outside the group, because it is also the older landing's address.

- **From `md` (768px):** a 244px white side menu (MESITA-6690, Pato: "must feel like the instagram lateral menu": the Mesita mark and the word "Mesita" at the top (MESITA-6704), the rows centred halfway down, 26px thin icons, regular words; the page you are on is bold with a thicker icon, no filled pill) down the window's left, a `#ebebeb` hairline at its right (MESITA-6682, Pato: the wine "gives me fatigue"; it was wine `#940543`; `components/guest/shell/TopBar.tsx`; MESITA-6673, Pato: "make mesita web a lateral menu again"; it replaces MESITA-6611's top bar), sticky and the window's height, the same on every route, `/business` too: the ink mark and "Mesita" (a link Home), then the rows, each with its icon, in two groups (MESITA-6706, Pato 2026-12-11): Create (`/create`, the AI sparkles icon) and Discover (MESITA-6683, a compass); then Consumers (`/app`, a person icon), Businesses (`/business`) and Referrals (`/referrals`); at the foot an ink Get App button (the Get the app modal, `components/guest/app/AppDialogs.tsx`, MESITA-6664: a plum top with the title, one line and the iPhone and Android boxes, then the QR; MESITA-6690 adds the kinds `reserve` and `discounts`, opened from a card's red Reserve and green Discounts, their title and line naming the place). **Create** (`/create`, `components/guest/create/CreatePage.tsx`, MESITA-6706, Pato: "create sounds better, its a big searchbar to write name"): a "Built by AI" pill, the title "Add a place", one line ("in seconds"), one big field, what the AI gathers, and three reasons. No modal (MESITA-6712, Pato: "why the fuck you have TWO UIs"): matches list under the field; one on Mesita opens its page, a new one shows its price and Continue in the same card, then Stripe. The city is picked on Discover's map: the chips from `md`, the city button below ([C1.2](search.md)). Home and Search fill the window's height beside it (`WIDE_PAGE_H` in `chrome.ts`). The `.guest-dark` class in `globals.css` makes a band white with ink words and a hairline (MESITA-6686, Pato: "remove the stupid wine color header"; it was wine `#940543`); every guest header wears it, the phone header too. The guest layout sets `theme-color` to white (`GUEST_PINK`), so an installed app's title bar and a phone's browser chrome are white.
- **Below `md`:** one column that copies the phone app. The page draws its own header, and the bottom bar is Discover · App (MESITA-6683) (`BottomBar`, `nav-items.ts`); Discover wears the Mesita mark, not a compass, MESITA-6705, white like the header (`.guest-dark`), the lit item an ink circle with a white icon.
- **Phone or wide is CSS breakpoints alone**, never a script, so the server's first paint is already the right frame.
- **A place** opened from a card, or a pasted `/place/<slug>`, is from `md` a white panel centred over a dark scrim (`overlay/SlideOverShell.tsx`): 440px wide, up to 880px tall, over Home's grid or Search's map, which do not move. The scrim, Escape or the place's Back closes it. Below `md` it is a full screen.
- **Routes and words.** `components/guest/routes.ts` is the one route table. `src/i18n/` carries `en`, `es-MX` and `pt-BR` catalogs. The language is the device's: `Accept-Language` on the server, then the browser's list. There is no picker and nothing is saved.

**One verb (MESITA-6718, Pato: "use always the same word").** Making a place Mesita does not list yet is **Create** everywhere on the guest web: the rail, the page title ("Create a place"), its button, each result row, Search's "Not on Mesita yet? Create it.", the dialog and `/pricing`. Spanish says Crear, Portuguese Criar. Claiming a place is a different act and keeps Claim.

## `/app`

`AppDownload.tsx` is the Consumers page (MESITA-6712, Pato: "four value propositions … QR below … don't add the Add a place nor the Referrals"; MESITA-6718 drew it like the Create page): white, one centred 760px column; a pink "Get the app" pill, the title, one line; one white card with the QR (from `md`) beside "On a computer? Scan this with your phone." and the two store boxes ("Soon" until live); the four tiles two by two, Global Discovery · Reservations Agent · Visit Discounts · Send Gifts; Terms · Privacy. `/referrals` (`ReferralsPage.tsx`, Pato: "make a full page"): the deal, where the code lives, the stores, the QR.

**The stores** (`src/lib/app-stores.ts`, MESITA-6620) read `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL`, each unset unless `https` on its store's host. Unset, `/app` is the page above. Set, that row links its store in plain text (badge files come on launch day) and `/app` sends a phone of that OS to it with a 307 (server-side `User-Agent`); `/app?all` keeps the list.

`/sign` answers with a 307 to `/app`.

## `/business`

Mesita Business is `components/guest/business/BusinessPage.tsx`, with its words under `guest.business.*` in three languages. It sells liquidity and never says "instant". Top to bottom:

- below `md` only (from `md` the shell's top bar is the menu, MESITA-6665), a wine menu header, sticky (`#940543`, `brand-pink-800`, MESITA-6651; the lit pill's word the same wine; MESITA-6638): the white mark and Mesita (a link Home), the menu Home · Search · Business (lit, a white pill) · App; no Claim (the hero holds the doors, MESITA-6639). It is the page's only header: the ink top bar returns nothing on `/business` and the phone's bottom bar is off there (the `business` row's `bar` is false); below 700px the menu takes a second row and scrolls sideways;
- the hero (MESITA-6707, Pato: "make landing cleaner"): "Liquidity that comes with future customers.", the lede, two buttons, Add your place (ink; opens the Add a place dialog) and Claim your place (outlined; to Mesita Business), then one quiet line, **No bank, no loan, no equity.** · Available in Mexico · United States · Canada, and `public/business/hero.webp`; no segment pills;
- **Business Solutions** (`#solutions`): Place Discovery (ink) and Prepaid Sales (pink), each a promise, ticks and chips naming what is inside;
- **Credit Mechanisms** (`#mechanisms`): Vouchers (per size: what the guest pays and holds, and what the place receives), Bids (the amounts, the bonus's fall, nothing charged with no taker) and Gifts; every card one shape (MESITA-6707): the icon, the name and its pink tag on one line, one sentence, then rows of name over a grey note with the value alone at the right, all plain text, no bold;
- **Business Modules** (`#modules`): Monitor (Views · Visits · Vouchers · Bids · Gifts · Payouts) and Manage (Profile · Premier · Payments · General), each tile two short sentences, what the page shows and what it is for (MESITA-6707);
- **Business Pricing** (`#pricing`): Business Free (US\$0, the fee, a checklist, Claim) and Business Premier (Pro's price, "marked Promoted"; Pro and Max are not named);
- **Download the App** (`#app`): the QR to `/app` in a pink box and a button per set store (`LIVE_STORES` of `lib/app-stores.ts`), none until the app is in a store;
- an ink card: "Get cash before the meal." and Claim.

Under 1000px the hero, the mechanisms, the modules and the app band stack; under 860px the two-card rows do; under 700px the type and padding shrink and module tiles go two a row.

`BIDS_ON` is a constant, true since bids went on in production (MESITA-6574, MESITA-6633): off, the Bids card, chip, module tile and the pricing words that name bids are not drawn, and Credit Mechanisms is two cards. No anonymous read answers the `bids` flag, so a PR that turns bids off flips the constant back.

No number is typed into the catalog. Premier's price and the fee percentages come from `src/lib/platform-prices.ts` ([C1.7](../pricing/plans-and-prices-page.md)). The voucher sizes, the bid amounts and bonus fall, and the countries come from `src/lib/credit-terms.ts`, twins of `VOUCHER_CATALOG`, `_shared/wallet/bids.ts` and `CONNECT_COUNTRIES`; `credit-terms.test.ts` fails when a twin and the server disagree. Amounts are shown in pesos ("MX\$1,000").

## The older landing (switch off)

With `GUEST_WEB` off, `/` is one static page built from `components/landing/`: a sticky bar with five anchors (Guests · Restaurants · Modules · Offers · Pricing), Open Mesita and Claim your place; the hero, "The app for going out."; Consumer Solutions (Global Discovery · Reservations Agent · Discount Credits); Restaurant Solutions (Place Discovery · Prepaid Sales); the eight Restaurant Modules; Voucher Offers (Small, Big); Pricing; a closing door per side; and a footer. It says what 🦚 Core's pitch sections say and nothing on it says Soon. The lists live in `components/landing/solutions.ts`: rename a product on Core first, then there. Checkout is described as led by the waiter: the waiter scans the guest's QR, and no code is named.

## Legal, share card, and checks

- **Terms** (`/terms`) and **Privacy** (`/privacy`) are the pages Settings › Support links to. Both open on a banner saying they are an unreviewed draft, not a contract. Terms says a Premier place is always marked "Promoted", which means a paid placement.
- The share card, "The app for going out.", is `opengraph-image.tsx`, drawn at build time.
- `retired-names.test.tsx` fails if the landing, `/business`, `/app`, `/pricing`, `/terms` or `/privacy` names a retired product or links a deleted staff host. `legal-routes.test.ts` walks `src/app` and skips `(group)` folders.
- `sitemap.ts` and `robots.ts`: [C1.5](seo.md).
