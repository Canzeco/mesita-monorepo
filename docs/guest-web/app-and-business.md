# The Consumers and Referrals pages, Mesita Business and the legal pages

Besides Discover, the place and Create, mesita.ai has four kinds of fixed pages: `/app`, the Consumers page and the address the QR codes point at; `/referrals`, the deal for bringing restaurants; `/business`, the pitch to restaurants; and the pricing and legal pages. This page also records the older marketing landing that still sits in the code. Every number on these pages comes from config twins pinned by tests, never typed into the words.

## `/app`

`src/app/(guest)/app/page.tsx` draws `components/guest/AppDownload.tsx`. **On a phone** (below `md`, MESITA-6850, Pato picked mock A) it draws `PhoneApps.tsx` instead: the Mesita header, then two photo cards sharing the screen above the bottom bar. On top Mesita: "Mesita for Consumers" and "Discover your local restaurants and cafés." over a small line, "Prepay and save up to 20%." (Pato's words, MESITA-6870; MESITA-6869 said "Get up to 20% extra when you prepay."; up to 20% because the Big voucher's +20% is the most a guest gets, Pato: "to be honest"; before it "Discover more and pay less." / "Restaurants, cafés, and bars in your city.", MESITA-6868, Pato: discovery and the saving; it was "Enjoy more and pay less at local restaurants, cafés, and bars.", MESITA-6858: no perks), then iPhone and Android buttons with the Apple and Android marks (every button black with a white border and white words, MESITA-6866). Below Mesita Business, on a smiling chef-owner standing in his restaurant (`public/guest/business-owner-wide.webp`, a generated 16:9 photo, MESITA-6865; it was a 4:5 close-up, MESITA-6855, and MESITA-6859's blurred zoom-out was dropped), full bleed, framed on him: "Mesita for Business", "Liquidity that comes with future customers." and three buttons, iPhone · Android · Web (business.mesita.ai). A store button links its store once its address is set (`lib/app-stores.ts`), else opens the Get the app modal. Who each card is for (MESITA-6856): a pill with the Mesita logo, black "Mesita for Consumers" (wine until MESITA-6866) and blue (`#2563eb`, the business console's bar) "Mesita for Business" (MESITA-6862, colors MESITA-6864), every word white. A deep fade under the words (MESITA-6854). Terms and Privacy sit small under the cards. From `md` the page below. It is the side menu's Consumer row, the bottom bar's App tab on a phone, the target of every "opens in the app" action on a place, and the address the QR codes encode (`https://mesita.ai/app`, drawn by `qrcode.react` in `AppQr.tsx`). The tab reads "Mesita apps".

It opens on one photo and a few words, drawn by `components/guest/PhotoPage.tsx`, which Referrals and the head of Businesses share. The photo is the window's height. Friends at dinner (`public/guest/consumers.webp`, a generated picture) fill it and fall to black at the foot, where the words sit in white:

- the title "Discover your local restaurants and cafés." and the line "Prepay and save up to 20%." (MESITA-6870, Pato's words; MESITA-6869 before; "Discover more and pay less." over "Restaurants, cafés, and bars in your city." in MESITA-6868; it was one sentence, "Enjoy more and pay less at local restaurants, cafés, and bars.", with no line), all white (MESITA-6858; red words tried and dropped for white, MESITA-6862). Before it the title was "Enjoy more and pay less." (MESITA-6851; it was "Go out for less.") with the line "Global discovery, reservations agent, visit discounts, and send gifts. Restaurants, cafés, and bars." from MESITA-6850; it was "Discovery, reservations, discounts and gifts for local restaurants, cafés and bars across Mexico, the United States and Canada.") (MESITA-6828 set the title, Pato: the old "The app for going out." was too generic; MESITA-6830 set the line);
- from `md`, at the right, the QR to `/app` with "For iPhone and Android." under it;
- below `md`, the photo is the whole screen: the word Mesita with its Beta tag sits on it in white (a dark fade at the top keeps it legible), no QR, the "For iPhone and Android." note as a glass chip under the line. Terms · Privacy, small and grey over a hairline, sit at the very foot of the page. From `md` those two links are in the side menu. The phone's bottom bar is white here as everywhere (MESITA-6853; it was ink while `/app` was a black photo page).

The page then scrolls on, on the same black (MESITA-6812, the blocks are `children` of `PhotoPage`, drawn in `AppDownload.tsx`):

- **In the app**: "Everything for a night out, in one app." and four cards, the four UVPs by Pato's names (2026-12-13), Global Discovery, Reservations Agent, Discount Credits, Gift Credits, the names English in every language, each an icon, a name and one sentence (`guest.apps.more.*`). Four across from `xl`, two from `md`, stacked on a phone.
- **Get the app** (`#get-app`): a plum card, "Get the app", "Find, book, save and gift from your phone.", the "For iPhone and Android." note as a pill (or a white button per live store), and from `md` the QR to `/app`, large, with "Scan with your phone." under it. A phone has no QR.

Nothing for places and no Referrals sit on this page. Under a link's hand-off (`AppHandoff`) and a Referrals code (`ReferralCodeView`) the photo alone is drawn shorter, with no header and none of the blocks below it (`embedded`).

**The stores** (`src/lib/app-stores.ts`) read `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL`. A value counts only if it is `https` on that store's own host (`apps.apple.com`, `play.google.com`). Unset, a store box in the app modals is inert (`aria-disabled`, no link, no chevron) and the two photo pages say "For iPhone and Android."; nothing on the web says the app is coming (MESITA-6828: it reads as available everywhere). Set, the box links its store with a plain-text line ("Download on the App Store", "Get it on Google Play"), a white button per live store takes the place of that note on both pages, and `/app` sends a phone of that OS straight to its store with a 307, read from the request's `User-Agent` on the server; `/app?all` keeps the page. Both values are inlined at build time.

`/sign` answers 307 to `/app`: the web never signs anyone in.

## `/referrals`

`src/app/(guest)/referrals/page.tsx` draws `components/guest/referrals/ReferralsPage.tsx`, the side menu's Referrals row. The tab reads "Referrals" and the canonical is `/referrals`. The same photo page as Consumers: a small restaurant at dusk with its owner at the door (`public/guest/referrals.webp`, a generated picture), the title "Earn 50%", the deal (restaurants brought with your code pay 20% less and you get 50% of their first year of Premier), and "Your code lives in the Mesita app.", under the QR from `md` and under the deal on a phone. The web makes no codes; `/create` takes one ([Referrals](../referrals/README.md)). The phone's bottom bar shows here, App lit (MESITA-6848; it was off).

## `/business`

`components/guest/business/BusinessPage.tsx`, Mesita Business's pitch to restaurants, cafés and bars. It sells liquidity, a guest paying today for meals later, and never says "instant". Its words are the `guest.business.*` keys in three languages; product, plan and module names (Mesita Business, Place Discovery, Business Free, Business Premier, Bids, Activity, Profile…) stay English, and "Claim" is kept as the phone says it ("Haz Claim de tu lugar"). `/about` answers 308 here (`next.config.ts`). What the business side does is [Business app](../business-app/README.md).

- **Below `md` only**, a sticky wine header (`#940543`): the white mark and Mesita (a link to `/`), nothing else. The menu is the phone's bottom bar, Discover · Create · App with App lit, as on every guest page (MESITA-6826, Pato: "the menu must be at the bottom"). From `md` the side menu replaces both.
- **The hero** (MESITA-6831, Pato: "this must also be full background"): the Consumers photo page, so the three side-menu pages look alike. `public/business/hero.webp` (a café owner opening the door to guests, generated) fills the window and falls to black at the foot, where "Liquidity that comes with future customers." and the lede sit in white; App Store and Google Play buttons once a store is live, the QR from `md`, and on a phone the white Mesita header over the photo (MESITA-6848; the word Mesita sat on the photo before). The page scrolls on into the white bands below. Create is the side menu's and the phone bar's; Claim is the closing card's. It replaced a split hero (words and two buttons left, the picture right).
- **How it works** (white, over a hairline): "Cash today. Guests tomorrow." and three plain numbered columns: a guest prepays (a Big voucher's price and credit), you get the money now (what the place keeps, less Stripe's card fee), they come back (repaid in meals, spends only at the place, never expires).
- **Business Solutions** (`#solutions`): Place Discovery and Prepaid Sales, each a promise with ticks and chips.
- No Credit Mechanisms band since MESITA-6841 (Pato 2026-12-13: "just leave Place Discovery, Prepaid Sales"); Prepaid Sales' chips still name Vouchers and Gifts.
- **Business Modules** (`#modules`): six white tiles on the grey band, Bids · Activity · Profile · Premier · Payments · General (Bids only while bids are on), three across from 1000px, two from 560px, one below (MESITA-6829, Pato: "modules are just" those six; Views, Visits, Vouchers, Gifts and Payouts live inside Activity).
- **Business Pricing** (`#pricing`): Business Free (US$0, the fees, a checklist, Claim) and Business Premier (US$120 a year, "More visibility on Mesita", higher spots on Home and the map; the page never says "Promoted").
- **Download the App** (`#app`): the QR to `/app` in a pink box and one button per live store, none until a store is set.
- A closing ink card, "Get cash before the meal.", with Claim.

Under 1000px the hero, mechanisms, modules and app band stack; under 860px the two-card rows do; under 700px the type and padding shrink.

**Bids.** `BIDS_ON` is a constant in the page, `true` while bids are on in production. Off, the Bids card, chip, module tile and the pricing words that name bids are not drawn. No anonymous read answers the `bids` flag, so turning bids off means flipping this constant in the same PR.

**The numbers.** Premier's price and the fees (5% on vouchers, 10% on bids, and so what a place keeps) come from `src/lib/platform-prices.ts`, twins of the server's rates. The voucher sizes, the bid amounts and bonus fall, and the countries come from `src/lib/credit-terms.ts`, twins of the server's `VOUCHER_CATALOG`, `_shared/wallet/bids.ts` and `CONNECT_COUNTRIES`. `credit-terms.test.ts` and `platform-prices.test.ts` fail when a twin and the server disagree. Amounts show in pesos ("MX$1,000"). The rules behind them are [Pricing](../pricing/README.md), [Vouchers](../vouchers/README.md) and [Bids](../bids/README.md).

## `/pricing`, `/terms`, `/privacy`

They sit outside the guest group and answer in both switch states.

- `/pricing` is [Plans and prices](../pricing/plans-and-prices-page.md).
- **Terms** (`/terms`) and **Privacy** (`/privacy`) are the pages the phone's Settings › Support links. Both open on a banner saying they are an unreviewed draft, not a contract. Terms says a Premier place is always marked "Promoted", which means a paid placement. Both are English only.
- The site's share card, "Enjoy more and pay less." (MESITA-6851), is `app/opengraph-image.tsx`, drawn at build time.

## The older landing

`src/app/page.tsx` still holds Mesita's earlier one-page marketing site, built from `components/landing/`: a sticky bar of anchors, the hero "The app for going out.", the consumer and restaurant solutions, the modules, the voucher offers, pricing, a closing door per side and a footer (its lists in `components/landing/solutions.ts`). Its guest-web branch draws the old Home grid. Neither is reachable: with `GUEST_WEB` on the proxy rewrites `/` to Discover, and with it off the proxy answers `/` with a 404 ([What the guest web is](overview.md#the-switch-guest_web)). `/pricing` still uses `components/landing/pricing-page.tsx`.

## Checks

- `retired-names.test.tsx` fails if the landing, `/business`, `/app`, `/pricing`, `/terms` or `/privacy` names a retired product or links a deleted staff host.
- `legal-routes.test.ts` walks `src/app` (skipping `(group)` folders), checks the sitemap's static routes match, and that both legal pages carry a title and the draft banner.
