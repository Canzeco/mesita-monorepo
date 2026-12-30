# The Mesita page, Referrals and the legal pages

Besides Discover, the place and Add, mesita.ai has three kinds of fixed pages: `/mesita`, what Mesita is for customers, places and investors; the thesis at `/investors/thesis`; and the pricing and legal pages. Every number on these pages comes from config twins pinned by tests, never typed into the words.

## `/mesita`

`components/guest/mesita/MesitaPage.tsx`, the menu's first item, Apps. A page under the black bar ([The frame](frame.md)), everything centred, the same words at every width. Since MESITA-8144 (Pato, 2026-12-29) it shows **three products**, and the drawing is `designs/apps-three-products/`. A product is its name, what it does in grey capsules, its buttons and its screens, with no line of words: Questions explains (Pato: "no describas nada"). The first five of its **six sections** are one height, 720px, on white and grey by turns (MESITA-8127). The page ends with its last question: no Contact there (MESITA-8128), nor in the header of any page (MESITA-8135). **Get in Touch** is in Mesita Business Website, where it opens Write to Mesita, and in Investors, where it opens the investors' form. It is black in both (`ROW_INK`), beside the pink one (Pato, 2026-12-29, MESITA-8149: "get in touch, different colors"; it was white). Every button is one size (`BUTTON_ROW` in `pitch/look.ts`). The words are `guest.mesita.*`; the three names are the same in Spanish:

1. **Hero**: the description line of [the thesis](investors.md), "Mesita is the global discovery and prepayment platform for visiting restaurants, cafes, and bars.", then a photo of a full restaurant at night from edge to edge.
2. **Mesita App** (`#app`): Prepayments. The two store buttons and the top of the Wallet on a phone.
3. **Mesita Website** (`#website`): Discovery, Prepayments, Reservations. The pink **Open the website**, to `/discover`, over a computer showing Discover and a phone showing a place's page.
4. **Mesita Business Website** (`#business`): Discovery, Prepayments, Capital. The pink **Open the portal**, to business.mesita.ai, and **Get in Touch**, over a computer and a phone showing the portal's Prepayments. It is a web portal, never an app (MESITA-8132): no store button here. Mesita Capital is not available yet, and the questions say so.
5. **Investors** (`#investors`): "We will raise our seed round soon.", the pink **Read our thesis** and **Get in Touch**, then a photo ([For Investors](investors.md)).
6. **Questions** (`#questions`, `Faq.tsx`): one list of twenty with long answers, no groups, each opening in place, all closed at first. They still describe the page as it was before MESITA-8144; Pato will rewrite them.

What the capsules promise that is not there yet: the website's Prepayments are bought at app.mesita.ai, where the website sends a customer, and Capital is not offered.

**Store buttons** (`pitch/StoreButtons.tsx`) show in Mesita App only. Each opens its store once that address is set on Vercel (`lib/app-stores.ts`); none is today, so a press changes its words to Coming soon. The Business phone app is [paused](../mobile-app/business-app-later.md), so no page offers it.

**The screens.** A website stands on a computer with a phone in front of its right edge, since it opens on both, and never as a window floating (Pato, 2026-12-29, MESITA-8136 and MESITA-8144). The phone is drawn in CSS around a picture in a whole iPhone's shape (`pitch/PhoneFrame.tsx`, `public/guest/screens/`): the Wallet, shot from the app, one file a language; `mesita-web-phone.webp`, a place's page shot from mesita.ai; `portal-phone.webp`, the portal's Prepayments. The laptop (`mesita/Computer.tsx`) wears the phone's metal edge and black bezel (MESITA-8137). On it the portal is drawn in code, with example names and amounts, and Discover is `mesita-web-wide.webp`, shot from mesita.ai on 2026-12-29. The website's and the portal's pictures are English in both languages. When a screen's look changes much, shoot or draw it again. The photos are in `public/guest/pages/`, generated from text in one pass; to change one, generate it again, never edit it.

What the lines may say: they promise no city we have not filled, never say "every restaurant", and say food and drinks, never meals, since a place may be a bar. No voucher box, bid or plan price. Mesita Capital is a purchase, never credit or a loan to the place, and says it is not available yet ([Products](../vocabulary/products.md)). The answer on what a place pays does not state Mesita's fee while it is not collected ([Mesita's fee](../pricing/mesitas-fee.md)); the answer on how Mesita earns states the rate.

**The numbers.** `src/lib/platform-prices.ts` twins the server's price seed; `MESITA_FEE_BPS` there twins `MESITA_FEE_BPS_VOUCHER`, `_BILL` and `_BID` in `_shared/wallet/money.ts`. The voucher sizes, the bid sizes and the countries come from `src/lib/credit-terms.ts`, twins of `VOUCHER_CATALOG`, `_shared/wallet/bids.ts` and `CONNECT_COUNTRIES`. `credit-terms.test.ts` and `platform-prices.test.ts` fail when a twin and the server disagree.

## Old addresses

- `/consumer-app` is the address the QR codes encode (`AppQr.tsx`) and the target of every **Get the app**, so it never changes. It is a redirect (`app/consumer-app/route.ts`): once a store address is set, a phone of that OS goes straight to its store; everyone else, and any phone with `?all`, goes to `/mesita#app`. `/app` and `/consumers` are 308s to it and `/sign` a 307.
- `/business-portal`, `/business`, `/businesses` and `/about` go to `/mesita#business`; `/investors` to `/mesita#investors`; `/investors/questions` to `/mesita#questions`. These are 307s (`next.config.ts`), since a browser keeps a 308 for good.
- `/app/return` is a separate route, the way back from Stripe.

Under a link's hand-off (`AppHandoff`) and a Referrals code (`ReferralCodeView`) `AppDownload` draws a photo alone (`PhotoPage`, `public/guest/consumers.webp`), with no header.

**The stores** (`src/lib/app-stores.ts`) read `NEXT_PUBLIC_APP_STORE_URL` and `NEXT_PUBLIC_PLAY_STORE_URL`. A value counts only if it is `https` on that store's own host (`apps.apple.com`, `play.google.com`). Unset, a store pill in the app modals is inert (`aria-disabled`, no link, no arrow), the photo page says "For iPhone and Android." and the Mesita page draws no store button. Both values are inlined at build time.

## Referrals

**Closed today** (MESITA-7215, [Referrals](../referrals/README.md)): no menu item, and `/referrals` goes on to `/add`. Open, it works like this.

`/referrals` (`components/guest/referrals/ReferralsPage.tsx`) is a page with its own menu item, after Add (Pato, 2026-12-15, MESITA-7099). It looks like Add: one photo that fills the window (a restaurant at dusk, its owner at the door, `public/guest/referrals.webp`), and the money first (MESITA-7113): "Earn up to US$80 per place.", "Made for influencers, open to anyone who knows good restaurants.", and three glass tiles, US$8 for a place added, US$80 for a place with Premier, US$800 for ten of those. The amounts are worked out by `referralEarnCents` (`lib/platform-prices.ts`) from the price twins and the twins of the server's 20% and 50%, pinned by `platform-prices.test.ts`. Then three numbered steps that say the whole deal (share your code with a restaurant; they add their place for 20% less; you get 50% of what they pay), one pink button, **Get your code in the app**, which opens `/consumer-app`, and a line for owners, "Your place isn't on Mesita? **Add it**", which opens `/add`. A referrer gets their code and link only in the phone app; the web signs no one in and makes no codes, though `/add` takes one ([Referrals](../referrals/README.md)). Add's Referrals pill links here. `/add?referrals`, where `/referrals` once redirected, goes on to this page.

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
