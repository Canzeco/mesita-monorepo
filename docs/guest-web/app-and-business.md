# The Consumers, Referrals and Business pages and the legal pages

Besides Discover, the place and Add, mesita.ai has three kinds of fixed pages: `/consumer-app`, the For Consumers page and the address the QR codes point at; `/business-portal`, the pitch to restaurants; `/investors`, how Mesita earns; and the pricing and legal pages. The old addresses `/app`, `/consumers`, `/business`, `/businesses` and `/about` answer a 308 to them, query kept (`next.config.ts`); `/app/return` is a separate route. Every number on these pages comes from config twins pinned by tests, never typed into the words.

## The two app pages

`/consumer-app` and `/business-portal` are drawn from the approved design `designs/three-pages/` (Pato, 2026-12-28, MESITA-8114): white, with the light header ([The frame](frame.md#the-light-header)), one 1200px column, the same words at every width. Their pieces live in `components/guest/pitch/`; from `lg` words and picture stand side by side, under it they stack, centred. In order:

- **The hero** (`Hero.tsx`): the slogan, one line, the button, and the app itself on a phone. The phone is drawn in CSS around a real screen (`PhoneFrame.tsx`): `public/guest/screens/<screen>-<en|es>.webp`, 1206 by 2622 pixels, a whole iPhone screen with its status bar, in the page's language. When an app's screen changes much, shoot it again.
- **Three products** (`Scene.tsx`), each its name (one word, English in every language), one line, and a picture. The name and the line are `guest.apps.listing.*`, which the app dialogs read too; the words inside a picture are `guest.apps.listing.scenes.*`.
- **The two guest apps**: [Two guest apps on the app pages](consumer-two-apps.md).
- **Frequently asked questions** (`Faq.tsx`, `guest.apps.listing.faq.<page>.*`), ten a page in named groups, each opening in place with a full answer, the first one open (Pato, 2026-12-28, MESITA-8118: more of them, with more information). Consumers: Your credit, Your money, The apps. Businesses: Getting started, The money. Every price and percent is a variable filled from the config twins. No answer says what Mesita charges a place, nor that there is no fee.

**The pictures** (`scenes.tsx`, `NearbyMap.tsx`) are examples, never a real place: "Your café", "Your taquería", "Your place". The credit on a card is what a voucher on sale gives, worked out from `lib/credit-terms.ts`; the menu's prices and Capital's MX$10,000 are examples in the code. People are initials, never faces. Each picture is one image with one label to a screen reader. The call's sound waves stand still for a visitor who asked for less motion.

**The photos** are in `public/guest/pages/`, generated from text in one pass; to change one, generate it again, never edit it. No photo appears on two different subjects' pages.

What the lines may say: they promise no city we have not filled, never say "every restaurant", and say food and drinks, never meals, since a place may be a bar. Neither page shows a voucher's price or bonus box (MESITA-8116), bids, fees or plan prices. Rewards is on neither.

## `/consumer-app`

`components/guest/consumers/ConsumersPage.tsx`: "Discover more and pay less.", one line ("Restaurants, cafés, and bars in your city." until a store is live, then "Download the app for iPhone and Android."), the button **See the Places** to `/discover`, and the store buttons, each only once its store address is set (none is today). Then Discounts (three places' cards with their credit), Reservations (Mesita's call to a place, then the confirmed table) and Discovery (a map with places as photo pins). It is the menus' For Consumers, the target of every "opens in the app" action on a place, and the address the QR codes encode (`https://mesita.ai/consumer-app`, drawn by `qrcode.react` in `AppQr.tsx`); the page itself shows no QR. The tab reads "Mesita apps". A Referrals link whose code nobody could type goes here.

Under a link's hand-off (`AppHandoff`) and a Referrals code (`ReferralCodeView`) `AppDownload` draws a photo alone (`PhotoPage`, `public/guest/consumers.webp`), with no header.

**The stores** (`src/lib/app-stores.ts`) read `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL`. A value counts only if it is `https` on that store's own host (`apps.apple.com`, `play.google.com`). Unset, a store pill in the app modals is inert (`aria-disabled`, no link, no arrow), the photo page says "For iPhone and Android." and the app pages draw no store button; nothing on the web says the app is coming. Set, each links its store, and `/consumer-app` sends a phone of that OS straight to its store with a 307, read from the request's `User-Agent` on the server; `/consumer-app?all` keeps the page. Both values are inlined at build time.

`/sign` answers 307 to `/consumer-app`: the web never signs anyone in.

## Referrals

**Closed today** (MESITA-7215, [Referrals](../referrals/README.md)): no menu item, and `/referrals` goes on to `/add`. Open, it works like this.

`/referrals` (`components/guest/referrals/ReferralsPage.tsx`) is a page with its own menu item, between Add and Consumers (Pato, 2026-12-15, MESITA-7099). It looks like Add: one photo that fills the window (a restaurant at dusk, its owner at the door, `public/guest/referrals.webp`), and the money first (MESITA-7113): "Earn up to US$80 per place.", "Made for influencers, open to anyone who knows good restaurants.", and three glass tiles, US$8 for a place added, US$80 for a place with Premier, US$800 for ten of those. The amounts are worked out by `referralEarnCents` (`lib/platform-prices.ts`) from the price twins and the twins of the server's 20% and 50%, pinned by `platform-prices.test.ts`. Then three numbered steps that say the whole deal (share your code with a restaurant; they add their place for 20% less; you get 50% of what they pay), one pink button, **Get your code in the app**, which opens `/consumer-app`, and a line for owners, "Your place isn't on Mesita? **Add it**", which opens `/add`. A referrer gets their code and link only in the phone app; the web signs no one in and makes no codes, though `/add` takes one ([Referrals](../referrals/README.md)). Add's Referrals pill links here. `/add?referrals`, where `/referrals` once redirected, goes on to this page.

## `/business-portal`

`components/guest/business/BusinessPage.tsx`: "Get discovered and get prepaid." (Pato, 2026-12-28, MESITA-8109; in Spanish "Que te descubran y que te paguen por adelantado."; the line names no Mesita Capital, which a place is offered once it already sells; "Empty tables become liquidity and customers." stood here before and is [an aim, not today's line](../future/empty-tables.md)) and one button, **Open Mesita for Businesses**, to business.mesita.ai; the page never prints that host (Pato, MESITA-7297). The Business phone app is [not in the stores yet](../mobile-app/business-app-later.md); once it is (`BUSINESS_APP_OPEN`), the buttons are Web and one per store with an address. It has no shortcut to `/add`.

Then Discovery (a place's profile), Prepayments (what a customer paid, landing in the place's own account) and Capital (a kitchen, and what Mesita pays for its food today). Capital says **Not available yet** under its line because it is not built. It is a purchase, never credit or a loan ([Products](../vocabulary/products.md)). What the business side does is [Business app](../business-app/README.md).

**The numbers.** On the landing's pricing page, Premier's price comes from `src/lib/platform-prices.ts`, a twin of the server's seed; only `/investors` prints Mesita's fee, as one rate, `MESITA_FEE_BPS.voucher`; `MESITA_FEE_BPS` in the same file is the twin of `MESITA_FEE_BPS_VOUCHER`, `_BILL` and `_BID` in `_shared/wallet/money.ts`. The voucher sizes, the two bid sizes with their fixed bonuses and the minutes a bid lives, and the countries come from `src/lib/credit-terms.ts`, twins of the server's `VOUCHER_CATALOG`, `_shared/wallet/bids.ts` and `CONNECT_COUNTRIES`. `credit-terms.test.ts` and `platform-prices.test.ts` fail when a twin and the server disagree. Amounts show in pesos ("MX$1,000"). The rules behind them are [Pricing](../pricing/README.md), [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md).

## `/investors`

For Investors, the two theses and the investors' questions: [For Investors](investors.md).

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
