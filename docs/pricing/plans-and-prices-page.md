# C1.7 Plans and prices

`mesita.ai/pricing` lists what a place can pay Mesita for, in `apps/web-landing` ([C. The landing](../guest-web/overview.md) has the rest of the site). The page is `src/app/pricing/page.tsx`; its words and layout are `src/components/landing/pricing-page.tsx`.

- **The plans.** Standard: adding a place Mesita does not list yet, one time, which shows up as usual. Premier, US$120 a year ("US$10 a month, charged yearly"), shows up higher, marked Promoted. Max is not shown (MESITA-6696). No multiplier or score is named ([Premier](../premier/overview.md)).
- **Where it answers.** Outside the guest web's `(guest)` group, like `/terms`, so it answers whatever `GUEST_WEB` says. The footer's "Plans and prices" and a line under the landing's Pricing table link it; the sitemap lists it.
- **Language.** `?lang=en|es-MX|pt-BR` when given (a shareable link), else the request's `Accept-Language`, else English. Product names stay English in every language, as the glossary keeps them. Promoted reads Promocionado and Promovido.

## What it says

Every rule line describes today's product. Two constants in `pricing-page.tsx` carry the switches, because the page is anonymous and cannot read a flag:

- **`PREMIER_RENEWS`**, false while the `premier_subscriptions` flag is off: Premier is paid one year at a time and does not renew by itself. True, the line reads that Premier is yearly and renews automatically until renewal is turned off ([Premier subscriptions](../premier/subscriptions.md)). The PR that turns the flag on flips it.
- **`UPGRADE_NEEDS_CLAIM`**, false until upgrades are gated on a claim: while nobody has claimed a place any signed-in guest may pay for its Premier, and only its owner once it is claimed. True, the line reads that upgrading a place already on Mesita requires claiming it.

Always said:

- no cancelling or downgrading in the middle of a year;
- adding a place does not make you its owner;
- paying never gives control of a place, only a verified claim does, and claiming is free;
- Premier only re-orders places that already pass the discovery quality floors. That line links [Premier](../premier/overview.md) on GitHub (the repo is public).

## The prices

Prices are in US dollars. No converted price is shown, and every amount carries "US\$", grouped as the reader's language groups it (pt-BR "US\$1.000").

The landing is anonymous and no `consumer-*` read answers `platform_prices`, so `src/lib/platform-prices.ts` holds the three prices (`place_create_cents`, `premier_pro_cents` = Premier, and `premier_max_cents`, kept as a twin but shown nowhere) as a twin of the server's `PLATFORM_PRICE_SEED` ([The Stripe catalog](stripe-catalog.md)). `platform-prices.test.ts` fails when the two disagree. An Admin › Pricing change owes a landing PR. The older landing's Pricing table, its Premier module line and Mesita Business at `/business` read the same module.

Mesita's voucher fee is not an Admin knob but a server constant, `MESITA_FEE_BPS_VOUCHER` (`_shared/wallet/money.ts`). `VOUCHER_FEE_BPS` in `platform-prices.ts` is its twin, `voucherFeePct()` and `voucherKeepPct()` turn it into the two percentages the pages print, and the same test fails when the twins disagree.
