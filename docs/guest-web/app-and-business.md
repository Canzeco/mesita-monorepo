# The Consumers, Referrals and Business pages and the legal pages

Besides Discover, the place and Add, mesita.ai has three kinds of fixed pages: `/consumer-app`, the For Consumers page and the address the QR codes point at; `/business-portal`, the pitch to restaurants; and the pricing and legal pages. The old addresses `/app`, `/consumers`, `/business`, `/businesses` and `/about` answer a 308 to them, query kept (`next.config.ts`); `/app/return` is a separate route. Every number on these pages comes from config twins pinned by tests, never typed into the words.

## `/consumer-app`

Both app pages are one component, `components/guest/AppListing.tsx`, read like an app store listing. They are one screen that never scrolls ("make it not scrollable"): the photo gives up the room the rest needs.

- **On a phone** (below `md`): the app's own dark plum header: the Mesita tile (a link to Discover), the app's name ("Mesita for Consumers" or "Mesita for Businesses") and how to get it ("Download the app for iPhone and Android." or "From any computer or phone."), in place of the plain Mesita header. Then the photo fills the top with only the slogan on it, in white over a fade, 44px; a white sheet with rounded top corners laps over the photo's foot and holds what it does, as rows split by hairlines, each icon dark on a pink tile, then a hairline and the dark store buttons, each with an outbound arrow (each feature's line says plainly what it does for you, and promises no city we have not filled: up to 20% extra credit, an AI that calls the place), then the bottom bar. No QR and no Terms or Privacy on a phone.
- **From `md`** (design D, Pato 2026-12-18, MESITA-7457; design B of MESITA-7456 lived an hour: "I don't like the text said … also the layout"): two halves, above the bottom bar or, from `lg`, under the top bar. On the left the photo, a rounded card with no words on it. On the right, centred: the slogan as a big headline in dark plum (68px from `xl`), the points as rows between hairlines, then the buttons (58px, dark plum) with a QR to the page itself beside them (72px in its white tile, MESITA-7460: "make QR bigger"; 44px before) (`/consumer-app` or `/business-portal`, `AppQr.tsx`) and "Scan with your phone"; where the row is too narrow the QR drops under the buttons. No label row, no line under the headline. A window under 800px tall takes a smaller headline and tighter rows, so it still fits one screen. No Terms or Privacy links on these pages; the pages themselves exist.
- **What it does** (`guest.apps.listing.*`): Consumers, three points, no more: Place Discovery, Reservations Agent, Prepaid Discounts; Business, two: Place Discovery, Prepaid Sales (Pato's list, 2026-12-18, MESITA-7459; the names English in every language; the consumer's first was Global Discovery until then; MESITA-7460 renamed the product everywhere). Each is a dark icon on a pink tile and that name. A phone prints the short `line` under it ("Every restaurant, café and bar near you, with photos and reviews."; "Skip the phone call. Our AI phones the place and books your table."; "Buy ahead at a place and get up to 20% more to spend there, or gift it to a friend."), which stays within three lines at 375px, so on a short phone (375 × 667) the photo keeps room for the slogan. From `md` the name is big (28px from `xl`), the names in one column, and beside it one sentence, `say` (under `lg` it sits under the name): "Every restaurant, café and bar around you, on one map."; "Our AI calls the place and gets your table."; "Buy ahead and get up to 20% extra to spend."; "Guests nearby see your place when they pick where to eat. Free."; "Guests buy credit today and spend it at your tables later.". One word a point (Find, Book, Save) lived an hour (MESITA-7457). "Buy", not "Pay", for credit, which the glossary keeps for paying a bill. The lines say what Core says (Notion, §2 and §3), promise no city we have not filled, and a gift is never "any place" or a whole meal: it is part of the credit the sender holds at one place.
- **The store buttons**: black with white words and the Apple and Android marks, on Consumers; Business has one button, **Open Mesita for Businesses**, since its phone app is [deprecated](../mobile-app/business-app-later.md) (`BUSINESS_APP_OPEN`; open, it is iPhone · Android · Web, in 15px words on a phone so all three fit at 375px). A store button links its store once its address is set (`lib/app-stores.ts`); until then it is inert, with no arrow and no modal, since the page already says what a modal would.

`src/app/(guest)/consumer-app/page.tsx` draws `components/guest/AppDownload.tsx`, which draws the listing for consumers: friends laughing over tacos on a Monterrey terrace with the Cerro de la Silla behind them (`public/guest/app-consumer.webp`, generated from the older terrace photo, zoomed out), "Discover more and pay less.". It is the menus' For Consumers, the target of every "opens in the app" action on a place, and the address the QR codes encode (`https://mesita.ai/consumer-app`, drawn by `qrcode.react` in `AppQr.tsx`). The tab reads "Mesita apps".

Under a link's hand-off (`AppHandoff`) and a Referrals code (`ReferralCodeView`) `AppDownload` draws the older photo page instead (`PhotoPage`, `public/guest/consumers.webp`, `embedded`): the photo alone, shorter, with no header.

**The stores** (`src/lib/app-stores.ts`) read `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL`. A value counts only if it is `https` on that store's own host (`apps.apple.com`, `play.google.com`). Unset, a store pill in the app modals is inert (`aria-disabled`, no link, no arrow) and the two photo pages say "For iPhone and Android."; nothing on the web says the app is coming. Set, the pill links its store, a white button per live store takes the place of that note on both pages, and `/consumer-app` sends a phone of that OS straight to its store with a 307, read from the request's `User-Agent` on the server; `/consumer-app?all` keeps the page. Both values are inlined at build time.

`/sign` answers 307 to `/consumer-app`: the web never signs anyone in.

## Referrals

**Closed today** (MESITA-7215, [Referrals](../referrals/README.md)): no menu item, and `/referrals` goes on to `/add`. Open, it works like this.

`/referrals` (`components/guest/referrals/ReferralsPage.tsx`) is a page with its own menu item, between Add and Consumers (Pato, 2026-12-15, MESITA-7099). It looks like Add: one photo that fills the window (a restaurant at dusk, its owner at the door, `public/guest/referrals.webp`), and the money first (MESITA-7113): "Earn up to US$80 per place.", "Made for influencers, open to anyone who knows good restaurants.", and three glass tiles, US$8 for a place added, US$80 for a place with Premier, US$800 for ten of those. The amounts are worked out by `referralEarnCents` (`lib/platform-prices.ts`) from the price twins and the twins of the server's 20% and 50%, pinned by `platform-prices.test.ts`. Then three numbered steps that say the whole deal (share your code with a restaurant; they add their place for 20% less; you get 50% of what they pay), one pink button, **Get your code in the app**, which opens `/consumer-app`, and a line for owners, "Your place isn't on Mesita? **Add it**", which opens `/add`. A referrer gets their code and link only in the phone app; the web signs no one in and makes no codes, though `/add` takes one ([Referrals](../referrals/README.md)). Add's Referrals pill links here. `/add?referrals`, where `/referrals` once redirected, goes on to this page.

## `/business-portal`

`components/guest/business/BusinessPage.tsx` draws the listing for businesses: a chef-owner, arms crossed, in his busy restaurant (`public/guest/app-business.webp`, generated), "Liquidity that comes with future customers.", Place Discovery and Prepaid Sales, and one button, **Open Mesita for Businesses**, to business.mesita.ai; the page never prints that host (Pato, MESITA-7297). It has no shortcut to `/add`. `src/app/(guest)/business-portal/page.tsx` draws it. What the business side does is [Business app](../business-app/README.md).

The page names no bids, no fees and no plan prices, so no flag switches any of it.

**The numbers.** On the landing's pricing page, Premier's price comes from `src/lib/platform-prices.ts`, a twin of the server's seed; no page prints Mesita's fee. The voucher sizes, the bid amounts and bonus fall, and the countries come from `src/lib/credit-terms.ts`, twins of the server's `VOUCHER_CATALOG`, `_shared/wallet/bids.ts` and `CONNECT_COUNTRIES`. `credit-terms.test.ts` and `platform-prices.test.ts` fail when a twin and the server disagree. Amounts show in pesos ("MX$1,000"). The rules behind them are [Pricing](../pricing/README.md), [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md).

## `/pricing`, `/terms`, `/privacy`

They sit outside the guest group and answer in both switch states.

- `/pricing` is [Plans and prices](../pricing/plans-and-prices-page.md).
- **Terms** (`/terms`) and **Privacy** (`/privacy`) are the pages the phone's Settings › Support links. Both open on a banner saying they are an unreviewed draft, not a contract. Terms says a Premier place is always marked "Premier", which means a paid placement. Both are English only.
- The site's share card, "Enjoy more and pay less.", is [Link previews › The site's card](../links/previews.md#the-sites-card).

## The older landing

Mesita's earlier one-page marketing site at `src/app/page.tsx` was deleted on 2026-12-17 (MESITA-7297): no request had reached it since Discover took `/`. Its sections still sit in `components/landing/`; `/pricing`, `/terms` and `/privacy` use that folder's nav, footer and `pricing-page.tsx`.

## Checks

- `retired-names.test.tsx` fails if `/business-portal`, `/consumer-app`, `/pricing`, `/terms` or `/privacy` names a retired product or links a deleted staff host.
- `legal-routes.test.ts` walks `src/app` (skipping `(group)` folders), checks the sitemap's static routes match, and that both legal pages carry a title and the draft banner.
