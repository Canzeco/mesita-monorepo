# About Mesita, Referrals and the legal pages

Besides the Guide, the place and Add, mesita.ai has three kinds of fixed pages: `/mesita`, About Mesita, for customers, places and investors; the thesis at `/investors/thesis`; and the pricing and legal pages. Every number on these pages comes from config twins pinned by tests, never typed into the words, but Mesita Capital's one example.

## `/mesita`

`components/guest/mesita/MesitaPage.tsx`, the menu's second item, **About Mesita** (Pato, 2026-12-30, MESITA-8152; Apps before). A page under the black bar ([The frame](frame.md)), everything centred, the same words at every width; the drawing is `designs/guide-and-about/`. Each product is a name, one line, its buttons and its screen. The words are `guest.mesita.*`; the product names are the same in Spanish. Pato grouped it the same day (MESITA-8155): **For Consumers**, **For Restaurants**, **For Investors** and **Support**; the first three stand in pink over their sections' names. Its nine sections:

1. **Hero**, white: "The global discovery and prepayments platform for visiting restaurants and cafes." and four pink links down the page, Guide, Wallet, Mesita and Business. No photo.
2. **Mesita Guide** (`#guide`), grey: "Discover the best restaurants and cafes. Add Mesita Partners to your Mesita Wallet." **Open the Guide** goes to `/discover`, over a computer (a phone on a phone). It is this website.
3. **Mesita Wallet** (`#wallet`), white: "All your prepaid cards for Mesita Partners in one app. Prepay and save up to 20%." The two store buttons and the Wallet on a phone.
4. **Mesita** (`#mesita`), grey: "Discovery and prepay, all in one app.", the guide and the wallet in one phone app. Its two store buttons always say Coming soon when pressed: the app is in no store, and the store addresses are the Wallet's. Under them two phones, the Guide's and the Wallet's, until the app has its own picture.
5. **Mesita Business** (`#business`), dark: "Manage your place for Mesita Guide and Mesita Wallet." The pink **Get in Touch** opens Write to Mesita and **Sign in** goes to business.mesita.ai, over the portal's Prepayments on a computer. There is no form for becoming a partner (Pato: "just one get in touch and sign in"). It is a web portal, never an app: no store button here.
6. **Mesita Capital** (`#capital`), white, For Restaurants too, under a **Not available yet** capsule: "Liquidity that comes with customers.", three numbered steps (Mesita pays you today, you serve them later, Mesita brings the customers), one example (US$5,000 today for US$10,000 in food and drinks, half the menu price) and a closing line.
7. **Investors** (`#investors`), grey: "We will raise our seed round soon.", the pink **Read our thesis** and **Get in Touch**, which opens the investors' form, then the photo of a full restaurant at night ([For Investors](investors.md)). It is also in the header of every page at `lg` and of this page on a phone.
8. **Questions** (`#questions`, `Faq.tsx`): one list of twenty with long answers, no groups, each opening in place, all closed at first. The drawing leaves them out; they stay because `/investors/questions` leads here, until Pato rewrites them.
9. **Footer**: the four groups, For Consumers (Mesita Guide, Mesita Wallet, Mesita), For Restaurants (Mesita Business), For Investors (Mesita Thesis) and Support (**Get in Touch**, which opens Write to Mesita), then Pricing, Terms and Privacy.

**The page shows Mesita's own screens.** The drawing pictured well-known New York restaurants as Mesita Partners; none has an agreement with Mesita, so a public page never shows them (`decision:` MESITA-8152).

**Store buttons** (`pitch/StoreButtons.tsx`) show in Mesita Wallet and Mesita. The Wallet's open its stores once each address is set on Vercel (`lib/app-stores.ts`); none is today, so a press changes its words to Coming soon. The Business phone app is [paused](../mobile-app/business-app-later.md), so no page offers it.

**The screens.** A website stands on a computer, never in a window floating (Pato, 2026-12-29, MESITA-8136); on a phone the Guide stands on a phone. The phone is drawn in CSS around a picture in a whole iPhone's shape (`pitch/PhoneFrame.tsx`, `public/guest/screens/`): the Wallet, shot from the app, one file a language; `mesita-web-phone.webp`, a place's page shot from mesita.ai. The laptop (`mesita/Computer.tsx`) wears the phone's metal edge and black bezel (MESITA-8137). On it the portal is drawn in code, with example names and amounts, and the Guide is `mesita-web-wide.webp`, shot from mesita.ai on 2026-12-29, with today's menu drawn over the picture's older one. The website's and the portal's pictures are English in both languages. When a screen's look changes much, shoot or draw it again. The photos are in `public/guest/pages/`, generated from text in one pass; to change one, generate it again, never edit it.

What the lines may say: they promise no city we have not filled, never say "every restaurant", and say food and drinks, never meals, since a place may be a bar. No voucher box, bid or plan price. Mesita Capital is a purchase, never credit or a loan to the place, and says it is not available yet ([Products](../vocabulary/products.md)). The answer on what a place pays does not state Mesita's fee while it is not collected ([Mesita's fee](../pricing/mesitas-fee.md)); the answer on how Mesita earns states the rate.

**The numbers.** `src/lib/platform-prices.ts` twins the server's price seed; `MESITA_FEE_BPS` there twins `MESITA_FEE_BPS_VOUCHER`, `_BILL` and `_BID` in `_shared/wallet/money.ts`. The voucher sizes, the bid sizes and the countries come from `src/lib/credit-terms.ts`, twins of `VOUCHER_CATALOG`, `_shared/wallet/bids.ts` and `CONNECT_COUNTRIES`. `credit-terms.test.ts` and `platform-prices.test.ts` fail when a twin and the server disagree.

## Old addresses

- `/consumer-app` is the address the QR codes encode (`AppQr.tsx`) and the target of every **Get the app**, so it never changes. It is a redirect (`app/consumer-app/route.ts`): once a store address is set, a phone of that OS goes straight to its store; everyone else, and any phone with `?all`, goes to `/mesita#wallet`. `/app` and `/consumers` are 308s to it and `/sign` a 307.
- `/about` goes to `/mesita`; `/business-portal`, `/business` and `/businesses` to `/mesita#business`; `/investors` to `/mesita#investors`; `/investors/questions` to `/mesita#questions`. These are 307s (`next.config.ts`), since a browser keeps a 308 for good.
- `/app/return` is a separate route, the way back from Stripe.

Under a link's hand-off (`AppHandoff`) and a Referrals code (`ReferralCodeView`) `AppDownload` draws a photo alone (`PhotoPage`, `public/guest/consumers.webp`), with no header.

**The stores** (`src/lib/app-stores.ts`) read `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL`. A value counts only if it is `https` on that store's own host (`apps.apple.com`, `play.google.com`). Unset, a store pill in the app modals is inert (`aria-disabled`, no link, no arrow), the photo page says "For iPhone and Android." and About Mesita's buttons say Coming soon when pressed. Both values are inlined at build time.

## Referrals

**Closed today** (MESITA-7215, [Referrals](../referrals/README.md)): no menu item, and `/referrals` goes on to `/add`. Open, it works like this.

`/referrals` (`components/guest/referrals/ReferralsPage.tsx`) is a page with its own menu item, after About Mesita (Pato, 2026-12-15, MESITA-7099). It looks like Add: one photo that fills the window (a restaurant at dusk, its owner at the door, `public/guest/referrals.webp`), and the money first (MESITA-7113): "Earn up to US$80 per place.", "Made for influencers, open to anyone who knows good restaurants.", and three glass tiles, US$8 for a place added, US$80 for a place with Premier, US$800 for ten of those. The amounts are worked out by `referralEarnCents` (`lib/platform-prices.ts`) from the price twins and the twins of the server's 20% and 50%, pinned by `platform-prices.test.ts`. Then three numbered steps that say the whole deal (share your code with a restaurant; they add their place for 20% less; you get 50% of what they pay), one pink button, **Get your code in the app**, which opens `/consumer-app`, and a line for owners, "Don't see your place? **Add it**", which opens `/add`. A referrer gets their code and link only in the phone app; the web signs no one in and makes no codes, though `/add` takes one ([Referrals](../referrals/README.md)). Add's Referrals pill links here. `/add?referrals`, where `/referrals` once redirected, goes on to this page.

## `/pricing`, `/terms`, `/privacy`

They sit outside the guest group and answer in both switch states.

- `/pricing` is [Plans and prices](../pricing/plans-and-prices-page.md).
- **Terms** (`/terms`) and **Privacy** (`/privacy`) are the pages the phone's Settings › Support links. Both open on a banner saying they are an unreviewed draft, not a contract. Terms says a Premier place is always marked "Premier", which means a paid placement. Privacy names the [Rewards](../rewards/README.md) visits card: what its place sees, and the scanning phone's random number. Both are English only.
- The site's share card, "Enjoy more and pay less.", is [Link previews › The site's card](../links/previews.md#the-sites-card).

## The older landing

Mesita's earlier one-page marketing site at `src/app/page.tsx` was deleted on 2026-12-17 (MESITA-7297): no request had reached it since Discover took `/`. Its sections and their words are deleted too (MESITA-7741). `components/landing/` holds what `/pricing`, `/terms` and `/privacy` draw: the nav, the footer, `pricing-page.tsx` and `legal.tsx`.

## Checks

- `retired-names.test.tsx` fails if `/mesita`, `/pricing`, `/terms` or `/privacy` names a retired product or links a deleted staff host.
- `legal-routes.test.ts` walks `src/app` (skipping `(group)` folders), checks the sitemap's static routes match, and that both legal pages carry a title and the draft banner.
