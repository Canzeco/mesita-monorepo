# The Consumers, Referrals and Business pages and the legal pages

Besides Discover, the place and Add, mesita.ai has three kinds of fixed pages: `/app`, the Consumers page and the address the QR codes point at; `/business`, the pitch to restaurants; and the pricing and legal pages. This page also covers the older marketing landing that sits in the code. Every number on these pages comes from config twins pinned by tests, never typed into the words.

## `/app`

Both app pages are one component, `components/guest/AppListing.tsx`, read like an app store listing. They are one screen that never scrolls ("make it not scrollable"): the photo gives up the room the rest needs.

- **On a phone** (below `md`): the app's own wine header: the Mesita tile (a link to Discover), the app's name ("Mesita for Consumers" or "Mesita for Businesses") and how to get it ("Download the app for iPhone and Android." or "Download the app, or use it on the web."), in place of the plain Mesita header. Then the photo fills the top with only the slogan on it, in white over a fade, 44px; a white sheet with rounded top corners laps over the photo's foot and holds what it does, as rows split by hairlines, each icon wine on a pale pink tile, then a hairline and the black store buttons, each with an outbound arrow (Businesses' three on a phone drop the arrow so "Android" fits) (each feature's line says plainly what it does for you, and promises no city we have not filled: up to 20% extra credit, an AI that calls the place), then the bottom bar. No QR and no Terms or Privacy on a phone.
- **From `md`**: two halves, above the bottom bar or, from `lg`, beside the side bar. On the left the photo, a rounded card with the slogan; on the right, centred, the app's name row (the wine Mesita tile, the name, where it runs: "For iPhone and Android." or "For iPhone, Android and the web."; on a phone the header carries it), the same rows split by hairlines, the store buttons (58px, the half's whole width; under `2xl`, 1536px, Business's Web button takes a row of its own), then, in a grey box, the QR to the page itself (`/app` or `/business`, `AppQr.tsx`) with "On a computer? Scan this with your phone.". No Terms or Privacy links on these pages; the pages themselves exist.
- **What it does** (`guest.apps.listing.*`, the names English in every language): Consumers, Global Discovery ("Every restaurant, café and bar near you, with photos and reviews."), Reservations Agent ("Skip the phone call. Our AI phones the place and books your table.") and Prepaid Discounts ("Buy ahead at a place and get up to 20% more to spend there, or gift it to a friend."; "Buy", not "Pay", which the glossary keeps for paying a bill); three, no more; Business, Place Discovery and Prepaid Sales. Each is a wine icon, the name and one line. A consumer line stays within three lines at 375px, so on a short phone (375 × 667) the photo keeps room for the slogan. The lines say what Core says (Notion, §2 and §3), and a gift is never "any place" or a whole meal: it is part of the credit the sender holds at one place.
- **The universal phone** (Consumers only, MESITA-7209; hidden today, `MESITA_LINE_OPEN`, MESITA-7217): a pale pink box over the store buttons with "Mesita's universal phone", **+1 628 296 0710** big in wine and "Call and book a table. No account needed."; a tap calls it. It is Mesita Line, which books for anyone it can ring back ([Guest calls in](../voice-agent/guest-calls-in.md)). The number is `lib/mesita-line.ts`, the server's twin, pinned by `mesita-line.test.ts`. To make room, the slogan shrinks on a phone under 700px tall, and from `md` the QR box hides in a window under 810px tall.
- **The store buttons**: black with white words and the Apple and Android marks, plus Web (business.mesita.ai) on Business. Business's three take 15px words and tighter gaps on a phone, so all three labels fit at 375px. A store button links its store once its address is set (`lib/app-stores.ts`), else opens the Get the app modal.

`src/app/(guest)/app/page.tsx` draws `components/guest/AppDownload.tsx`, which draws the listing as the Consumer App: friends laughing over tacos on a Monterrey terrace with the Cerro de la Silla behind them (`public/guest/app-consumer.webp`, generated from the older terrace photo, zoomed out), "Discover more and pay less.". It is the menus' Consumers, the target of every "opens in the app" action on a place, and the address the QR codes encode (`https://mesita.ai/app`, drawn by `qrcode.react` in `AppQr.tsx`). The tab reads "Mesita apps".

Under a link's hand-off (`AppHandoff`) and a Referrals code (`ReferralCodeView`) `AppDownload` draws the older photo page instead (`PhotoPage`, `public/guest/consumers.webp`, `embedded`): the photo alone, shorter, with no header.

**The stores** (`src/lib/app-stores.ts`) read `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL`. A value counts only if it is `https` on that store's own host (`apps.apple.com`, `play.google.com`). Unset, a store pill in the app modals is inert (`aria-disabled`, no link, no arrow) and the two photo pages say "For iPhone and Android."; nothing on the web says the app is coming. Set, the pill links its store, a white button per live store takes the place of that note on both pages, and `/app` sends a phone of that OS straight to its store with a 307, read from the request's `User-Agent` on the server; `/app?all` keeps the page. Both values are inlined at build time.

`/sign` answers 307 to `/app`: the web never signs anyone in.

## Referrals

**Closed today** (MESITA-7215, [Referrals](../referrals/README.md)): no menu item, and `/referrals` goes on to `/add`. Open, it works like this.

`/referrals` (`components/guest/referrals/ReferralsPage.tsx`) is a page with its own menu item, between Add and Consumers (Pato, 2026-12-15, MESITA-7099). It looks like Add: one photo that fills the window (a restaurant at dusk, its owner at the door, `public/guest/referrals.webp`), and the money first (MESITA-7113): "Earn up to US$80 per place.", "Made for influencers, open to anyone who knows good restaurants.", and three glass tiles, US$8 for a place added, US$80 for a place with Premier, US$800 for ten of those. The amounts are worked out by `referralEarnCents` (`lib/platform-prices.ts`) from the price twins and the twins of the server's 20% and 50%, pinned by `platform-prices.test.ts`. Then three numbered steps that say the whole deal (share your code with a restaurant; they add their place for 20% less; you get 50% of what they pay), one wine button, **Get your code in the app**, which opens `/app`, and a line for owners, "Your place isn't on Mesita? **Add it**", which opens `/add`. A referrer gets their code and link only in the phone app; the web signs no one in and makes no codes, though `/add` takes one ([Referrals](../referrals/README.md)). Add's Referrals pill links here. `/add?referrals`, where `/referrals` once redirected, goes on to this page.

## `/business`

`components/guest/business/BusinessPage.tsx` draws the listing as the Business App: a chef-owner, arms crossed, in his busy restaurant (`public/guest/app-business.webp`, generated), "Liquidity that comes with future customers.", Place Discovery ("Guests nearby find your place when they choose where to eat. Claiming it is free.") and Prepaid Sales ("Regulars pay you today for meals they eat later. No bank, no loan."), and iPhone · Android · Web. It has no shortcut to `/add`. `/about` answers 308 here (`next.config.ts`). What the business side does is [Business app](../business-app/README.md).

The page names no bids, no fees and no plan prices, so no flag switches any of it.

**The numbers.** On the landing's pricing page, Premier's price and the fees (5% on vouchers, 10% on bids, and so what a place keeps) come from `src/lib/platform-prices.ts`, twins of the server's rates. The voucher sizes, the bid amounts and bonus fall, and the countries come from `src/lib/credit-terms.ts`, twins of the server's `VOUCHER_CATALOG`, `_shared/wallet/bids.ts` and `CONNECT_COUNTRIES`. `credit-terms.test.ts` and `platform-prices.test.ts` fail when a twin and the server disagree. Amounts show in pesos ("MX$1,000"). The rules behind them are [Pricing](../pricing/README.md), [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md).

## `/pricing`, `/terms`, `/privacy`

They sit outside the guest group and answer in both switch states.

- `/pricing` is [Plans and prices](../pricing/plans-and-prices-page.md).
- **Terms** (`/terms`) and **Privacy** (`/privacy`) are the pages the phone's Settings › Support links. Both open on a banner saying they are an unreviewed draft, not a contract. Terms says a Premier place is always marked "Promoted", which means a paid placement. Both are English only.
- The site's share card, "Enjoy more and pay less.", is [Link previews › The site's card](../links/previews.md#the-sites-card).

## The older landing

`src/app/page.tsx` holds Mesita's earlier one-page marketing site, built from `components/landing/`: a sticky bar of anchors, the hero "The app for going out.", the consumer and restaurant solutions, the modules, the voucher offers, pricing, a closing door per side and a footer (its lists in `components/landing/solutions.ts`). It is not reachable: with `GUEST_WEB` on the proxy rewrites `/` to Discover, and with it off the proxy answers `/` with a 404 ([What the guest web is](overview.md#the-switch-guest_web)). `/pricing` uses `components/landing/pricing-page.tsx`.

## Checks

- `retired-names.test.tsx` fails if the landing, `/business`, `/app`, `/pricing`, `/terms` or `/privacy` names a retired product or links a deleted staff host.
- `legal-routes.test.ts` walks `src/app` (skipping `(group)` folders), checks the sitemap's static routes match, and that both legal pages carry a title and the draft banner.
