# What Premier is

Premier is the one plan paid to Mesita for a place: **Mesita Premier**, **US$200 a year**, pitched as "US$16.67 a month, charged yearly", sold as a one-time Stripe Checkout payment that never renews by itself; when the year ends, someone buys another year (the seed price; Admin › Payments sets the live one). Only Free and Premier exist. Pro became Premier (tier 1); how much it multiplies a place's rank is one operator number, the **Premier multiplier** on Admin › Discovery › Feeds (default 2, the factor Pro had; MESITA-6694); **Max is retired**: no door sells it (`SOLD_TIERS` in `_shared/premier/premier-purchase.ts`; a start for tier 2 answers 400 `tier_retired`), and a place that still holds Max days keeps them until they run out. The place's **level** is the running plan's, or Free with none. The level buys promoted spots on Home and the Map and a **Promoted** label; it never buys organic rank, never shows a place the quality floors hide, and never verifies the place. This page covers what it buys, what readers see, the two flags, the prices, who may buy, and how the level is stored.

## What it buys

- **Promoted spots on Home and the Map, not a higher organic rank.** Every place enters each feed's Inorganic lane. There a Premier place scores the Premier multiplier (`params.mix.premierMultiplier`, set on Admin › Discovery › Feeds, default 2; a place with old Max days the larger of 3 and it; `premierFactorOf` in `_shared/premier/boost.ts`), raised to the lane's Premier exponent, so Premier places fill the ad slots first. Organic lanes ignore the plan. The ranking itself is [Signals](../discovery/signals.md) and [Lanes and feeds](../discovery/lanes-and-feeds.md).
- **Premier only re-orders places that already pass the discovery quality floors.** A Premier place ranks higher among the places every gate and floor lets through; Premier never shows a place the floors hide and never hides one. The public pricing page (`mesita.ai/pricing`, `apps/web-landing/src/components/landing/pricing-page.tsx`) says this and links to this section.
- **Ad counters.** Each ad slot reports one impression when it reaches a screen and one tap when the guest opens it, once per app launch, through `consumer-premier-ad-record`. The server counts each (viewer, place, kind) once a day (limit `premier_ad_records_per_caller_day`; the viewer is the guest's id or a keyed hash of the address) and ignores a place with no paid plan. `business-premier-get` still answers the counts (`ads`), but Business › Premier draws no numbers (MESITA-6662, Pato: "don't show analytics on premier").
- Owner copy names where the place shows up, never a reach in kilometres, because reach depends on Admin settings.

## What owners and guests read

No multiplier reaches a reader: no screen, landing page or Stripe line names one.

- **The plans** read Free "Shows up as usual" and Premier "Shows up higher" (es-MX "Aparece como siempre · más arriba", pt-BR "Aparece como sempre · mais acima"). No live screen names Pro, and Max shows only for old Max days (the dark subscription screens still do: the phone's Me › Plan card reads "Premier Pro" / "Premier Max" and its Me › Notifications renewal row "Your Premier Pro renews …"); Admin's state chips read Off · Premier · Max like Business's (`premierTierChip` in `apps/web-admin/src/lib/state-vocabulary.ts` and `apps/web-business/src/lib/state-vocabulary.ts`). The same words appear on Business › Premier (`apps/web-business/src/i18n/locales/premier/`), the phone's Upgrade page (`upgrade.perk.*`), the add-a-place plan lines (`search.paid.plan.*.line`), the landing's pricing table and `/pricing`, and Stripe's Checkout line (`refillPerk` in `_shared/premier/premier-purchase.ts`).
- **The mark.** A Premier place carries a small **Promoted** label (es-MX "Promocionado", pt-BR "Promovido"): the gold pill on Home and Search cards, the place screen's first fact, Search's result rows (phone key `place.promoted`), place-profile's `PremierBadge` and profile facts (`PROMOTED_LABEL`), and a Premier pin on [the Map](../map/the-map.md). It never names the level. Google-only rows never carry it.
- **Business** says "marked Promoted"; Free says "Not promoted" and "No Promoted label". The plan cards carry no level badge; the State card and Find results show chips Off · Premier (Max only for old Max days), and a tier the build does not know reads plain "Premier", never a wrong level.
- The multipliers stay internal; the score overlay keeps its debug words.

## The two flags

Two keys of `app_config.feature_flags` decide what a door sells. Neither gates the add-a-place checkout, which always sells the place alone or with a year of Premier ([Premier at add](at-add.md)). Both are off in production.

| Flags | What the doors sell |
|---|---|
| both off | a one-time year of Premier at the full price; Business › Premier is read-only ([One-time purchases](purchases.md)) |
| `genesis_premier_plans` on | the same years, plus queued renewals and the owner's purchase in the Business app |
| `premier_subscriptions` on | a yearly Stripe subscription per place instead of the years; built and dark, it contradicts the one-time rule of 2026-12-11, is never turned on, and its removal is part of MESITA-6696 ([Premier subscriptions](subscriptions.md)) |

With `premier_subscriptions` on, the pricing page must also say Premier renews: `PREMIER_RENEWS` in `pricing-page.tsx` is false today.

## Plans and prices

- Premier is priced on Admin › Payments (`platform_prices`, column `premier_pro_cents`, US$200 (migration `20270201120000`); `premier_max_cents` stays stored for the retired Max, which nothing sells): one US$ price, for every country, for `REFILL_PACK_DAYS` = 365. `REFILL_PACK_CENTS` is the seed and the fallback when the row cannot be read. A save that names `premier_max_cents` is refused 400 `plan_retired` before anything is read, and no order between Premier and Max is checked (`_shared/pricing/pricing-admin.ts`). Each save also makes the yearly Stripe Price of each price it changes, so Premier's is the Product "Mesita Premier Pro" ([The Stripe catalog](../pricing/stripe-catalog.md)), which the subscriptions charge.
- Doors that charge read prices strictly (`premierPackForCharge`): a failed read answers 503 `prices_unavailable` and opens nothing. Doors that only show a price fall back to the seed. No door prices by country.
- Every amount a person or Stripe reads carries the currency ("US$200"), never a bare "$", which reads as pesos in Mexico.
- A referral code takes 20% off the place's first Premier purchase only (a later year answers `code_first_only`, MESITA-6698) while `genesis_partners` is on (off, a sent code is refused `partner_codes_off`) and never grants days by itself ([Referrals](../referrals/README.md)). A subscription bought for a place that already exists never takes a code.

## Who may buy, and where

- **Who.** Anyone, for any place, claimed or not (MESITA-6931, Pato 2026-12-14: "anyone can upgrade a place, even if they don't own the place"): a signed-in guest in the app, anyone with no sign-in on mesita.ai, the owner in Business. Owning a place never hides or refuses the one-time year. A place with Premier running gets a year queued after it. The owner inherits the plan and the days already paid. With `premier_subscriptions` on, only the verified owner buys: Upgrade on an unclaimed place starts the claim first ([Upgrade through the claim](upgrade-via-claim.md)).
- **Three doors**, all priced and refused by the same server code (`startRefill` in `_shared/premier/refill-checkout.ts`):
  - the place screen's [Upgrade page](upgrade-page.md) in the guest app (`consumer-premier-refill-start`, `consumer-premier-refill-get`);
  - Mesita Business › Premier (`business-premier-start`, `business-premier-get`);
  - the add-a-place checkout ([Premier at add](at-add.md)).
- **Business › Premier** (`/places/<id>/premier`, `PremierPanel`; the phone's Business side `features/business/screens/premier-screen.tsx`) shows the level, the plans and the plan days running and queued (who bought them, until when: "Bought by the owner" or "Bought by a guest"; "Given by Mesita" on old rows), and no ad counts. With both flags off it is read-only and `business-premier-start` answers 404 `not_available`.
- **With `genesis_premier_plans` on** the owner buys there too. `business-premier-start` (Google sign-in only) takes `{place_id, tier, return_url}`; `return_url` must be the place's Premier page, and an editor or a Google account with no seat gets 403 `owner_only` before any purchase row or Stripe call. `business-premier-get` (optional `session_id`) first settles the caller's own open purchases at the place, then adds `plans: true`, the current `plan` with its end date, both `packs` with kind, amount, currency and end date (an editor sees them `owner_only`), the no-refunds line, and `purchase` after a Checkout return. An owner who signs in by phone buys from the guest app's Upgrade page under the same rule.

## The level

- `places.premier_tier` (0 · 1 · 2) is the higher of the running one-time year in `place_manual_premier` (old Max days before Premier) and the place's live subscription in `premier_subscriptions` ([Premier subscriptions › The level](subscriptions.md#the-level)). With `premier_subscriptions` off no subscription row exists.
- `place_premier_recompute(place_id)` is its only writer. It is called by the `place_manual_premier` trigger, by every subscription row transition, and by `place_premiers_recompute_due()` (pg_cron `recompute-premier`, every 5 minutes, over every place with a level, a year that just started, or a live subscription row). Never by hand and never by the webhook.
- **Stored names.** The wire key is still `boost_tier` (`PLACE_DB_COLUMN` maps it), and `_shared/premier/boost.ts` keeps the old name. Tables and two EFs say refill: `premier_refill_purchases`, `consumer-premier-refill-start`, `consumer-premier-refill-get`. The rest say Premier: `business-premier-get`, `business-premier-start`, `cron-premier-sync` (pg_cron `sync-premier`). Premier has no codes of its own.
