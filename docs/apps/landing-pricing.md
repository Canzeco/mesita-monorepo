# C1.7 Plans and prices

`mesita.ai/pricing` (MESITA-6470, pricing plan step 8) lists what a place can pay Mesita for, in `apps/web-landing` ([C. The landing](landing.md) has the rest of the site). The page is `src/app/pricing/page.tsx`; its words and layout are `src/components/landing/pricing-page.tsx`.

- **The plans.** Standard, adding a place Mesita does not list yet, US\$10 one time, which shows up as usual; Premier Pro, US\$100 a year, shows up higher; Premier Max, US\$1,000 a year, shows up highest; both marked Promoted. No multiplier or score is named ([Premier](../discovery/premier.md#what-owners-and-guests-read)).
- **Where it answers.** Outside the guest web's `(guest)` group, like `/terms`, so it answers whatever `GUEST_WEB` says. The footer's "Plans and prices" and a line under the landing's Pricing table link it; the sitemap lists it.
- **Language.** `?lang=en|es-MX|pt-BR` when given (a shareable link), else the request's `Accept-Language`, else English. Product names stay English in every language, as the glossary keeps them; Promoted reads Promocionado and Promovido.

## What it says, as the code does today

Every rule line describes today's product, read from the live `app_config` on 2026-12-09 (`feature_flags` holds neither `premier_subscriptions` nor `genesis_premier_plans`). Two constants in `pricing-page.tsx` carry the switches:

- **`PREMIER_RENEWS`**, false while `premier_subscriptions` is off: Premier is paid one year at a time and does not renew by itself. True, the line reads that Premier is yearly and renews automatically until renewal is turned off ([Premier subscriptions](../discovery/premier-subscriptions.md)). The PR that turns the flag on flips it.
- **`UPGRADE_NEEDS_CLAIM`**, false until the claim-gated upgrade (MESITA-6467): while nobody has claimed a place any signed-in guest may pay for its Premier, and only its owner once it is claimed. True, the line reads that upgrading a place already on Mesita requires claiming it.

Always said: no cancelling or downgrading in the middle of a year; adding a place does not make you its owner; paying never gives control of a place, only a verified claim does, and claiming is free; Premier only re-orders places that already pass the discovery quality floors, linking that line in [Premier](../discovery/premier.md#what-it-buys) on GitHub (the repo is public).

## The prices

US dollars, placeholders until Pato answers the currency question (MESITA-6406): no converted price is shown, and every amount carries "US\$", grouped as the reader's language groups it (pt-BR "US\$1.000"). The landing is anonymous and no `consumer-*` read answers `platform_prices`, so `src/lib/platform-prices.ts` holds the three as a twin of the server's `PLATFORM_PRICE_SEED` ([The Stripe catalog](../discovery/stripe-catalog.md)); `platform-prices.test.ts` fails when the two disagree. The live row matched the seed on 2026-12-09. An Admin › Pricing change owes a landing PR. The landing's Pricing table and its Premier module line read the same module (they said US\$99 and US\$999 before), as does Mesita Business at `/business` (Business Premier is Pro's price). Mesita's voucher fee is not an Admin knob but a server constant, `MESITA_FEE_BPS_VOUCHER` (5%, `_shared/wallet/money.ts`); the same file's `VOUCHER_FEE_BPS` is its twin, `voucherFeePct()` and `voucherKeepPct()` say 5% and 95%, and the same test fails when they disagree (MESITA-6614).
