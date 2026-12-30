# Products, About, Referrals and the legal pages

Besides the Guide, the place and Add, mesita.ai has a few fixed pages: `/products`, the five products; `/mesita`, About, what Mesita is and its investors; the thesis at `/investors/thesis`; and the pricing and legal pages. Every number on these pages comes from config twins pinned by tests, never typed into the words.

The menu is **Guide · Products · About** (Pato, 2026-12-30, MESITA-8156; Mesita Guide · About Mesita for a few hours before). Both pages stand under the black bar ([The frame](frame.md)), everything centred, few words, one screen per product; the drawing is `designs/guide-products-about/`. Their shared parts are in `components/guest/mesita/parts.tsx`: each ends on its own **Questions** (`#questions`), then one line of links, Investors, Pricing, Terms, Privacy and Get in Touch.

## `/products`

`components/guest/products/ProductsPage.tsx`, words `guest.products.*`. "Mesita Products", five pink links down the page, then a section each. A product is a name, what it does, its button or a grey capsule that says why it has none, and its screen. The product names are the same in Spanish.

| Section | What it says | Button | Screen |
| --- | --- | --- | --- |
| **Mesita App** (`#app`) | Discovery & Prepay | Coming soon | the Guide's phone and the Wallet's, until the app has its own picture |
| **Mesita Guide** (`#guide`) | Discovery. "Quantity, Quality, Interface." and "Premiers, Partners, and Everyone Else." | **Open the Guide**, to `/discover` | the Guide on a laptop |
| **Mesita Wallet** (`#wallet`) | Prepay. "Save your favorite Mesita Partners and get a prepaid card for each one." | Coming soon; the store buttons once an address is set | the Wallet on a phone |
| **Mesita Business** (`#business`), dark | Get discovered, get prepaid and get capital. "Manage your place for Mesita Guide and Mesita Wallet." | **Get in Touch** and **Sign in** (business.mesita.ai) | Prepayments on a laptop |
| **Mesita Capital** (`#capital`) | "Liquidity that comes with customers." | Not available yet | none |

The Wallet's line says the cards are the ones a customer saves: not every Partner is in it, and no line promises everyone 20% (Pato, 2026-12-30). Mesita Capital is its name and one line, with no steps, no example and no explanation; the questions below explain it (the same day, MESITA-8164). There is no form for becoming a Partner, only Get in Touch. Mesita Business is a web portal, never an app: no store button there.

## `/mesita`

`components/guest/mesita/MesitaPage.tsx`, words `guest.mesita.*`, called **About** in the menu.

1. **The sentence**: "Mesita is the global discovery and prepayments platform for visiting restaurants and cafes."
2. **The thesis's four parts**, one line and one product each: Prepay (Mesita Wallet), Discovery (Mesita Guide), Together (Mesita App), Capital (Mesita Capital). Each links its section of Products. Discovery's line never mentions prepaying; that is Together's. The rows keep the anchors `#wallet`, `#guide`, `#mesita` and `#capital` that the products had here.
3. **Investors** (`#investors`): "We will raise our seed round soon.", the pink **Read our thesis** and **Get in Touch**, which opens the investors' form ([For Investors](investors.md)). No photo (Pato, 2026-12-30).

**The questions** (`Faq.tsx`) are one list split in two, none on both pages: Products has fifteen, for customers and then for places; About has five, on the company, how it earns, Capital, a place that closes, and the round. Each opens in place, all closed at first.

**The pages show Mesita's own screens.** The first drawing pictured well-known New York restaurants as Mesita Partners; none has an agreement with Mesita, so a public page never shows them (`decision:` MESITA-8152).

**The screens.** A website stands on a computer, never in a window floating (Pato, 2026-12-29, MESITA-8136); at every width. The phone is drawn in CSS around a picture in a whole iPhone's shape (`pitch/PhoneFrame.tsx`, `public/guest/screens/`): the Wallet, shot from the app, one file a language; `mesita-web-phone.webp`, a place's page shot from mesita.ai. The laptop (`mesita/Computer.tsx`) wears the phone's metal edge and black bezel (MESITA-8137). On it the portal is drawn in code, with example names and amounts, and so is the Guide, over the map of `mesita-web-wide.webp`, shot from mesita.ai on 2026-12-29, with three real places, none marked Premier or Partner. The website's and the portal's pictures are English in both languages. When a screen's look changes much, shoot or draw it again. The photos are in `public/guest/pages/`, generated from text in one pass; to change one, generate it again, never edit it.

What the lines may say: they promise no city we have not filled, never say "every restaurant", and say food and drinks, never meals, since a place may be a bar. No voucher box, bid or plan price. Mesita Capital is a purchase, never credit or a loan to the place, and says it is not available yet ([Products](../vocabulary/products.md)). The answer on what a place pays does not state Mesita's fee while it is not collected ([Mesita's fee](../pricing/mesitas-fee.md)); the answer on how Mesita earns states the rate.

**The numbers.** `src/lib/platform-prices.ts` twins the server's price seed; `MESITA_FEE_BPS` there twins `MESITA_FEE_BPS_VOUCHER`, `_BILL` and `_BID` in `_shared/wallet/money.ts`. The voucher sizes, the bid sizes and the countries come from `src/lib/credit-terms.ts`, twins of `VOUCHER_CATALOG`, `_shared/wallet/bids.ts` and `CONNECT_COUNTRIES`. `credit-terms.test.ts` and `platform-prices.test.ts` fail when a twin and the server disagree.

## Old addresses

- `/consumer-app` is the address the QR codes encode (`AppQr.tsx`) and the target of every **Get the app**, so it never changes. It is a redirect (`app/consumer-app/route.ts`): once a store address is set, a phone of that OS goes straight to its store; everyone else, and any phone with `?all`, goes to `/products#wallet`. `/app` and `/consumers` are 308s to it and `/sign` a 307.
- `/about` goes to `/mesita`; `/business-portal`, `/business` and `/businesses` to `/products#business`; `/investors` to `/mesita#investors`; `/investors/questions` to `/mesita#questions`. These are 307s (`next.config.ts`), since a browser keeps a 308 for good.
- `/app/return` is a separate route, the way back from Stripe.

Under a link's hand-off (`AppHandoff`) and a Referrals code (`ReferralCodeView`) `AppDownload` draws a photo alone (`PhotoPage`, `public/guest/consumers.webp`), with no header.

**The stores** (`src/lib/app-stores.ts`) read `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL`. A value counts only if it is `https` on that store's own host (`apps.apple.com`, `play.google.com`). Unset, a store pill in the app modals is inert (`aria-disabled`, no link, no arrow), the photo page says "For iPhone and Android." and Products says Coming soon. Both values are inlined at build time.

## Referrals

**Closed today** (MESITA-7215, [Referrals](../referrals/README.md)): no menu item, and `/referrals` goes on to `/add`. Open, it works like this.

`/referrals` (`components/guest/referrals/ReferralsPage.tsx`) is a page with its own menu item, after About (Pato, 2026-12-15, MESITA-7099). It looks like Add: one photo that fills the window (a restaurant at dusk, its owner at the door, `public/guest/referrals.webp`), and the money first (MESITA-7113): "Earn up to US$80 per place.", "Made for influencers, open to anyone who knows good restaurants.", and three glass tiles, US$8 for a place added, US$80 for a place with Premier, US$800 for ten of those. The amounts are worked out by `referralEarnCents` (`lib/platform-prices.ts`) from the price twins and the twins of the server's 20% and 50%, pinned by `platform-prices.test.ts`. Then three numbered steps that say the whole deal (share your code with a restaurant; they add their place for 20% less; you get 50% of what they pay), one pink button, **Get your code in the app**, which opens `/consumer-app`, and a line for owners, "Don't see your place? **Add it**", which opens `/add`. A referrer gets their code and link only in the phone app; the web signs no one in and makes no codes, though `/add` takes one ([Referrals](../referrals/README.md)). Add's Referrals pill links here. `/add?referrals`, where `/referrals` once redirected, goes on to this page.

## `/pricing`, `/terms`, `/privacy`

They sit outside the guest group and answer in both switch states.

- `/pricing` is [Plans and prices](../pricing/plans-and-prices-page.md).
- **Terms** (`/terms`) and **Privacy** (`/privacy`) are the pages the phone's Settings › Support links. Both open on a banner saying they are an unreviewed draft, not a contract. Terms says a Premier place is always marked "Premier", which means a paid placement. Privacy names the [Rewards](../rewards/README.md) visits card: what its place sees, and the scanning phone's random number. Both are English only.
- The site's share card, "Enjoy more and pay less.", is [Link previews › The site's card](../links/previews.md#the-sites-card).

## The older landing

Mesita's earlier one-page marketing site at `src/app/page.tsx` was deleted on 2026-12-17 (MESITA-7297): no request had reached it since Discover took `/`. Its sections and their words are deleted too (MESITA-7741). `components/landing/` holds what `/pricing`, `/terms` and `/privacy` draw: the nav, the footer, `pricing-page.tsx` and `legal.tsx`.

## Checks

- `retired-names.test.tsx` fails if `/mesita`, `/products`, `/pricing`, `/terms` or `/privacy` names a retired product or links a deleted staff host.
- `legal-routes.test.ts` walks `src/app` (skipping `(group)` folders), checks the sitemap's static routes match, and that both legal pages carry a title and the draft banner.
