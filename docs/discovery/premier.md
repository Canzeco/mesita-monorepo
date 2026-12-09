# E. Premier (the one paid mark)

Premier is a plan a place pays Mesita for, one year at a time: **Mesita Pro** or **Mesita Max**. **Premier** is the level that results: the running plan's, or Free with none. Mesita gives no Premier: the mark comes only from a paid plan, and it never verifies the place. How it moves the ranking is [Signals and the Premier factor](signals.md); how a purchase is stored and settled is [Premier purchases](premier-purchases.md); the yearly subscription replacing it, built behind the `premier_subscriptions` flag (off) so far, is [Premier subscriptions](premier-subscriptions.md); the guest's page is [The Upgrade page](premier-upgrade-page.md).

## What it buys

- **Promoted spots on Home and the Map, not a higher organic rank.** Every place enters each feed's Inorganic lane; a Pro place scores ×4 and a Max place ×9 there at the default Premier exponent 2, so Pro and Max fill the ad slots first ([Lanes and feeds](lanes-and-feeds.md)). Organic lanes ignore the plan.
- **Premier only re-orders places that already pass the discovery quality floors.** A Pro or Max place ranks higher among the places every gate and floor already lets through; Premier never shows a place the floors hide and never hides one. The pricing page links this line.
- Each ad slot counts: one impression when it reaches a screen, one tap when the guest opens it, once per app launch (the server counts once per viewer a day anyway). Business › Premier shows Shown and Opened. Only a Pro or Max place in an ad slot moves the counters.
- Owner copy names where the place shows up, never reach in kilometres, because reach depends on Admin settings.

## What owners and guests read

No multiplier reaches a reader (MESITA-6389): no screen, landing page or Stripe line names one.

- **The plans** read Free "Shows up as usual", Pro "Shows up higher", Max "Shows up highest" (es-MX "Aparece como siempre · más arriba · hasta arriba", pt-BR "Aparece como sempre · mais acima · no topo"): on Business › Premier (`apps/web-business/src/i18n/locales/premier/`), the phone's Upgrade page (`upgrade.perk.*`), the add-a-place plan lines (`search.paid.plan.*.line`), the landing page's pricing table, and Stripe's Checkout line (`refillPerk` in `_shared/premier/premier-purchase.ts`).
- **The mark.** A Pro or Max place is marked with a small **Promoted** label (es-MX "Promocionado", pt-BR "Promovido"): the gold pill on Home and Search cards, the place screen's first fact, Search's result rows (phone key `place.promoted`), and place-profile's `PremierBadge` and profile facts (`PROMOTED_LABEL`); a Premier pin on the map ([The Map](the-map.md)). Never a level. Google-only rows never carry it.
- Business › All, the Premier tab and its plan cards say "marked Promoted"; Free says "Not promoted" and "No Promoted label". The Business plan cards carry no level badge; the State card and Find results show chips Off · Pro · Max, and a tier the build does not know reads plain "Premier", never a wrong level.
- The ranking's multipliers (`PREMIER_FACTOR`, the Inorganic lanes' exponents) are internal; the score overlay keeps its debug words.

## Plans and prices

- Priced on Admin › Pricing (`platform_prices.premier_pro_cents` and `premier_max_cents`, one US$ price each for every country; seed US$100 and US$1,000 a year, `REFILL_PACK_CENTS`, the fallback when the row cannot be read) for `REFILL_PACK_DAYS` = 365. Admin › Pricing refuses a save where Pro costs the same as Max or more (`premierOrderBroken`).
- Each Admin › Pricing save of Pro or Max also makes a yearly Stripe Price ("Mesita Premier Pro", "Mesita Premier Max") and stores its id (MESITA-6460, [The Stripe catalog](stripe-catalog.md)); today's purchases do not charge it yet; the yearly subscription start does, once the `premier_subscriptions` flag is on (MESITA-6462).
- Each purchase is one Stripe Checkout `payment` on Mesita's own account, in USD, card only: no subscription, no invoice, no saved card, nothing renews by itself. Every amount a person or Stripe reads carries the currency ("US$100"), never a bare "$", which reads as pesos in Mexico.
- Doors that charge read prices strictly (`premierPackForCharge`): a failed read answers 503 `prices_unavailable`, opens nothing, and each start logs the amount; no door reads the place's country to price it. Doors that only show a price fall back to the seed.
- **Three kinds** (with `genesis_premier_plans` on, named by the server from the place's days): **new**, a year of Pro or Max at the full price; **upgrade**, Pro to Max for the difference on the Pro days left, the end date unchanged, at today's prices; **renew**, a year of the same plan at the full price, queued behind the running one. Upgrades only go up: Pro while Max runs or is queued is refused `downgrade`. The queue holds at most 731 days, a running year and one renewal; a second renewal is refused `cap_reached`. With the flag off a door sells the full pack only, and Max over Pro is refused `upgrade_needed`.
- Each door takes a partner code for 10% off, which never grants days by itself ([Referrals](../referrals/README.md)). Mesita's other money from a place is in [Credits](../credits/README.md).

## Who may buy, and where

- **Who** (MESITA-5668): while nobody owns the place, any signed-in guest; once it is claimed, only its owner. Every other buyer is refused 403 `owner_only`. The owner inherits the plan and the days already paid.
- **Three doors**, all priced and refused by the same server code (`startRefill` in `_shared/premier/refill-checkout.ts`): the add-a-place checkout (the place alone, or with a year of Pro or Max; [Apps](../apps/README.md)), the place screen's Upgrade page in the guest app, and Mesita Business › Premier.
- **Business › Premier** shows the place's level, the plan days running and queued (who bought them, until when: "Bought" or "Bought by a guest"), and its ad impressions and taps; `business-premier-get` is that read. With `genesis_premier_plans` on, the owner buys there too: `business-premier-start` (Google sign-in only) takes `{place_id, tier, return_url}`, where `return_url` must be the place's Premier page (`/places/<id>/premier`), and answers 403 `owner_only` to an editor or a Google account with no seat, before any purchase row or Stripe call. `business-premier-get` (optional `session_id`) then first settles the caller's own open purchases at the place, and adds `plans: true`, the current `plan` with its end date, both `packs` with kind, amount, currency and end date (an editor sees them `owner_only`), the no-refunds line, and `purchase` for a Checkout return. With the flag off the start answers 404 `not_available` and the read is read-only. An owner who signs in by phone buys from the place screen in the guest app under the same rule.

## The level

- `places.premier_tier` (0 · 1 · 2; 1 = Pro, 2 = Max on the wire and in the DB) is the running plan days in `place_manual_premier`, Max days before Pro. Its trigger and `place_premiers_recompute_due()` (pg_cron `recompute-premier`, every 5 min) write it, never a hand.
- **Stored names**: the wire keeps the key `boost_tier` (`PLACE_DB_COLUMN` maps it), and the old wire tiers `boost_2x` · `boost_5x` · `boost_10x` and `_shared/premier/boost.ts` keep theirs. Tables, wire keys and EF names say refill. The EFs say Premier: `business-premier-get`, `business-premier-start`, the guest's `consumer-premier-refill-start` · `consumer-premier-refill-get`, and `cron-premier-sync` (pg_cron job `sync-premier`). Premier has no codes of its own.

**History.** Select and Boosted were killed for one word, Premier (Pato: "use the word Premier"). Plans were 30 days, then 90 (MESITA-3203), then a year (MESITA-3386). Admin grants (MESITA-3937) and the Mesita-days path (MESITA-5423) are gone. The guest label was "Ad" until MESITA-6389 (2026-12-08).
