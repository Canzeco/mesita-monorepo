# Plans and prices

`mesita.ai/pricing` is the public page that lists what a place can pay Mesita for: **Add a place** (US$20, one time, for a place Mesita does not list yet; included when added with Premier) and **Premier** (US$200 a year, "US$16.67 a month, charged yearly", shown higher, marked Promoted). It also states the rules a buyer must read first. It lives in `apps/web-landing`: the route is `src/app/pricing/page.tsx`, its words and layout `src/components/landing/pricing-page.tsx`. The rest of the site is in [Guest web](../guest-web/README.md).

## The plans

- **Add a place**, US$20 one time (MESITA-6951): adds a place Mesita does not list yet; it shows up as usual; included when you add it with Premier.
- **Premier**, US$200 a year ("US$16.67 a month, charged yearly"): shows up higher on Home and the Map, marked Promoted.

Max is not shown: Premier is one plan since 2026-12-11 (MESITA-6696).

No multiplier or score is named; the outcomes are said in plain words. What Premier does to ranking is in [Premier](../premier/README.md).

## Where it answers

- The route sits outside the guest web's `(guest)` group, like `/terms`, so it answers whatever the guest web switch (`GUEST_WEB`) says.
- The footer's "Plans and prices" links it, as does a line under the Pricing table on the About page (`src/components/landing/pricing.tsx`); the sitemap lists it (`src/lib/sitemap-static.ts`).
- Language: `?lang=en|es-MX|pt-BR` when given (a shareable link), else the request's `Accept-Language`, else English. Product names stay English in every language; Promoted reads Promocionado and Promovido.

## What it says

Every rule line describes today's product. The page is anonymous and cannot read a feature flag, so two constants in `pricing-page.tsx` carry the switches:

- **`PREMIER_RENEWS`**, false while the `premier_subscriptions` flag is off: the page says Premier is paid one year at a time and does not renew by itself. True, it says Premier is yearly and renews automatically until renewal is turned off ([Premier subscriptions](../premier/subscriptions.md)). The PR that turns the flag on flips it.
- **`UPGRADE_NEEDS_CLAIM`**, false until upgrades require a claim: anyone may pay for any place's Premier, claimed or not, with no account on mesita.ai (MESITA-6931). True, the line says that upgrading a place already on Mesita requires claiming it first.

Always said:

- no cancelling or downgrading in the middle of a year;
- adding a place does not make you its owner;
- paying never gives control of a place; only a verified claim does, and claiming is free;
- Premier only re-orders places that already pass Mesita's quality floors. That line links the Premier doc on GitHub (the repo is public).

## The prices

Prices are in US dollars, paid by card. No converted price is shown, and every amount carries "US$", grouped as the reader's language groups it (pt-BR "US$1.000").

The page is anonymous and no `consumer-*` read answers the platform prices, so `src/lib/platform-prices.ts` holds the three prices (`place_create_cents`, `premier_pro_cents` = Premier, and `premier_max_cents`, kept as a twin but shown nowhere) as a twin of the server's `PLATFORM_PRICE_SEED` ([The Stripe catalog](stripe-catalog.md)). `src/lib/__tests__/platform-prices.test.ts` fails when the two disagree, so an Admin › Payments change owes a landing PR. The About page's Pricing table, its Premier module line and Mesita Business at `/business` read the same module.

Mesita's fee is not an Admin setting but server constants ([Mesita's fee](mesitas-fee.md)). `VOUCHER_FEE_BPS` (500), `BILL_FEE_BPS` (500) and `BID_FEE_BPS` (1000) in `platform-prices.ts` are their twins; `voucherFeePct()`, `voucherKeepPct()` and `bidFeePct()` turn them into the percentages the pages print, and the same test fails when the twins disagree.
