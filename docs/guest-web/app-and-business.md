# The Consumers, Referrals and Business pages and the legal pages

Besides Discover, the place and Add, mesita.ai has three kinds of fixed pages: `/consumer-app`, the For Consumers page and the address the QR codes point at; `/business-portal`, the pitch to restaurants; `/investors`, how Mesita earns; and the pricing and legal pages. The old addresses `/app`, `/consumers`, `/business`, `/businesses` and `/about` answer a 308 to them, query kept (`next.config.ts`); `/app/return` is a separate route. Every number on these pages comes from config twins pinned by tests, never typed into the words.

## `/consumer-app`

Both app pages are one component, `components/guest/AppListing.tsx`. They scroll, and say the same words at every width: only the layout changes (Pato, 2026-12-28, MESITA-8107; one screen that never scrolled, with shorter words on a phone, before). Three parts, in order:

- **The pitch.** On a phone, the app's own dark plum header (the Mesita tile, a link to Discover; the app's name; how to get it) stays at the top. Under it the photo, 60% of the window and at most 480px tall, with the slogan on it in white; a white sheet with rounded top corners laps over its foot and holds the rows and the buttons. From `md`, the photo is a rounded card on the left with no words on it, and on the right stand the slogan, the rows between hairlines, the buttons and a QR to the page itself (`AppQr.tsx`; "Scan to download Mesita" on Consumers).
- **The two guest apps**, Mesita and Mesita Mini, on both pages: [Two guest apps on the app pages](consumer-two-apps.md).
- **Frequently asked questions** (`guest.apps.listing.faq.*`), four a page, each opening in place. Consumers: where credit is spent, when the bonus comes, whether credit expires, giving it to a friend. Businesses: who receives the money, what the place owes, whether Capital is a loan, whether there are two apps to manage.

**What it does** (`guest.apps.listing.*`). Each row is a dark icon on a pink tile, the product's name (one word, English in every language) and one line, `line`, which the app dialogs read too.

- Consumers has three, in this order: Discounts, Reservations, Discovery. Businesses has three: Discovery, Prepayments, Capital. Rewards is on neither.
- **The three vouchers** stand under Discounts, on Consumers only (Pato, 2026-12-28, MESITA-8108), as three small grey boxes: **Small** MX$200 +5%, **Medium** MX$500 +10%, **Big** MX$2,000 +20%. They show the price and the bonus on top, from the twins in `credit-terms.ts`; their names stay English in Spanish, and they are text, never buttons.
- Capital sits under a grey **Not available yet** capsule because it is not built. It is a purchase, never credit or a loan ([Products](../vocabulary/products.md)).
- The lines promise no city we have not filled, never say "every restaurant", and say food and drinks, never meals: a place may be a bar. A gift is part of the credit the sender holds at one place.

- **The store buttons**: black with white words and the Apple and Android marks, on Consumers; Business has one button, **Open Mesita for Businesses**, since its phone app is [not in the stores yet](../mobile-app/business-app-later.md) (`BUSINESS_APP_OPEN`; open, it is iPhone · Android · Web, in 15px words on a phone so all three fit at 375px). A store button links its store once its address is set (`lib/app-stores.ts`); until then it is inert, with no arrow and no modal, since the page already says what a modal would.

`src/app/(guest)/consumer-app/page.tsx` draws `components/guest/AppDownload.tsx`, which draws the listing for consumers: three well-dressed friends laughing over tacos on a chic Monterrey terrace (Pato: they look well-off, never scruffy) with the Cerro de la Silla behind them (`public/guest/app-consumer.webp`, portrait 4:5, generated from text in one pass to look like a plain film photo, the mountain drawn from a real photo of it; to change it, generate it again, never edit the picture, since repeated AI edits gave the last one a plastic look), "Discover more and pay less.". It is the menus' For Consumers, the target of every "opens in the app" action on a place, and the address the QR codes encode (`https://mesita.ai/consumer-app`, drawn by `qrcode.react` in `AppQr.tsx`). The tab reads "Mesita apps".

Under a link's hand-off (`AppHandoff`) and a Referrals code (`ReferralCodeView`) `AppDownload` draws the older photo page instead (`PhotoPage`, `public/guest/consumers.webp`, `embedded`): the photo alone, shorter, with no header.

**The stores** (`src/lib/app-stores.ts`) read `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL`. A value counts only if it is `https` on that store's own host (`apps.apple.com`, `play.google.com`). Unset, a store pill in the app modals is inert (`aria-disabled`, no link, no arrow) and the two photo pages say "For iPhone and Android."; nothing on the web says the app is coming. Set, the pill links its store, a white button per live store takes the place of that note on both pages, and `/consumer-app` sends a phone of that OS straight to its store with a 307, read from the request's `User-Agent` on the server; `/consumer-app?all` keeps the page. Both values are inlined at build time.

`/sign` answers 307 to `/consumer-app`: the web never signs anyone in.

## Referrals

**Closed today** (MESITA-7215, [Referrals](../referrals/README.md)): no menu item, and `/referrals` goes on to `/add`. Open, it works like this.

`/referrals` (`components/guest/referrals/ReferralsPage.tsx`) is a page with its own menu item, between Add and Consumers (Pato, 2026-12-15, MESITA-7099). It looks like Add: one photo that fills the window (a restaurant at dusk, its owner at the door, `public/guest/referrals.webp`), and the money first (MESITA-7113): "Earn up to US$80 per place.", "Made for influencers, open to anyone who knows good restaurants.", and three glass tiles, US$8 for a place added, US$80 for a place with Premier, US$800 for ten of those. The amounts are worked out by `referralEarnCents` (`lib/platform-prices.ts`) from the price twins and the twins of the server's 20% and 50%, pinned by `platform-prices.test.ts`. Then three numbered steps that say the whole deal (share your code with a restaurant; they add their place for 20% less; you get 50% of what they pay), one pink button, **Get your code in the app**, which opens `/consumer-app`, and a line for owners, "Your place isn't on Mesita? **Add it**", which opens `/add`. A referrer gets their code and link only in the phone app; the web signs no one in and makes no codes, though `/add` takes one ([Referrals](../referrals/README.md)). Add's Referrals pill links here. `/add?referrals`, where `/referrals` once redirected, goes on to this page.

## `/business-portal`

`components/guest/business/BusinessPage.tsx` draws the listing for businesses: a chef-owner, arms crossed, in his busy restaurant (`public/guest/app-business.webp`, portrait 4:5, generated from text in one pass like the Consumers photo and under the same rule: generate it again, never edit it), "Get discovered, get regulars, and get prepaid." (Pato, 2026-12-26, MESITA-8070; "Get discovered and get prepaid." before, MESITA-7773; in Spanish "Que te descubran, que regresen y que te paguen por adelantado."; the line names no Mesita Capital, which a place is offered once it already sells; "Empty tables become liquidity and customers." stood here before and is [an aim, not today's line](../future/empty-tables.md)), the three Business points, and one button, **Open Mesita for Businesses**, to business.mesita.ai; the page never prints that host (Pato, MESITA-7297). It has no shortcut to `/add`. `src/app/(guest)/business-portal/page.tsx` draws it. What the business side does is [Business app](../business-app/README.md).

The page names no vouchers, no bids, no fees and no plan prices, so no flag switches any of it.

**The numbers.** On the landing's pricing page, Premier's price comes from `src/lib/platform-prices.ts`, a twin of the server's seed; only `/investors` prints Mesita's fee, as one rate, `MESITA_FEE_BPS.voucher`; `MESITA_FEE_BPS` in the same file is the twin of `MESITA_FEE_BPS_VOUCHER`, `_BILL` and `_BID` in `_shared/wallet/money.ts`. The voucher sizes, the two bid sizes with their fixed bonuses and the minutes a bid lives, and the countries come from `src/lib/credit-terms.ts`, twins of the server's `VOUCHER_CATALOG`, `_shared/wallet/bids.ts` and `CONNECT_COUNTRIES`. `credit-terms.test.ts` and `platform-prices.test.ts` fail when a twin and the server disagree. Amounts show in pesos ("MX$1,000"). The rules behind them are [Pricing](../pricing/README.md), [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md).

## `/investors`

For Investors and the thesis have their own page: [For Investors](investors.md).

## `/pricing`, `/terms`, `/privacy`

They sit outside the guest group and answer in both switch states.

- `/pricing` is [Plans and prices](../pricing/plans-and-prices-page.md).
- **Terms** (`/terms`) and **Privacy** (`/privacy`) are the pages the phone's Settings › Support links. Both open on a banner saying they are an unreviewed draft, not a contract. Terms says a Premier place is always marked "Premier", which means a paid placement. Privacy names the [Rewards](../rewards/README.md) visits card: what its place sees, and the scanning phone's random number. Both are English only.
- The site's share card, "Enjoy more and pay less.", is [Link previews › The site's card](../links/previews.md#the-sites-card).

## The older landing

Mesita's earlier one-page marketing site at `src/app/page.tsx` was deleted on 2026-12-17 (MESITA-7297): no request had reached it since Discover took `/`. Its sections and their words are deleted too (MESITA-7741). `components/landing/` holds what `/pricing`, `/terms` and `/privacy` draw: the nav, the footer, `pricing-page.tsx` and `legal.tsx`.

## Checks

- `retired-names.test.tsx` fails if `/business-portal`, `/consumer-app`, `/pricing`, `/terms` or `/privacy` names a retired product or links a deleted staff host.
- `legal-routes.test.ts` walks `src/app` (skipping `(group)` folders), checks the sitemap's static routes match, and that both legal pages carry a title and the draft banner.
