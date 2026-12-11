# E. Premier (the one paid mark)

Premier is a plan paid to Mesita for a place, one year at a time: **Mesita Pro** or **Mesita Max**. **Premier** is the level that results: the running plan's, or Free with none. Mesita gives no Premier: the mark comes only from a paid plan, and it never verifies the place. How it moves the ranking is [Signals and the Premier factor](../discovery/signals.md); the guest's page is [The Upgrade page](upgrade-page.md).

**What is on.** Two feature flags decide what a door sells, and both are off in production:

- **Both off (today):** each door sells a one-time year of Pro or Max at the full price, charged once, nothing renews ([Premier purchases](purchases.md)). The Business app shows Premier and sells nothing.
- **`genesis_premier_plans` on:** the same one-time years, plus upgrades for the difference, renewals, the owner's purchase in the Business app and the add-a-place bundles.
- **`premier_subscriptions` on:** the doors sell one yearly Stripe subscription per place instead of the one-time years, and only the verified owner buys ([Premier subscriptions](subscriptions.md)). Built and dark.

## What it buys

- **Promoted spots on Home and the Map, not a higher organic rank.** Every place enters each feed's Inorganic lane; there a Pro place scores premierFactor 2 and a Max place 3, raised to the lane's Premier exponent, so Pro and Max fill the ad slots first ([Lanes and feeds](../discovery/lanes-and-feeds.md)). Organic lanes ignore the plan.
- **Premier only re-orders places that already pass the discovery quality floors.** A Pro or Max place ranks higher among the places every gate and floor already lets through; Premier never shows a place the floors hide and never hides one. The pricing page (`mesita.ai/pricing`, [The landing](../guest-web/overview.md)) says this line and links here.
- Each ad slot counts: one impression when it reaches a screen, one tap when the guest opens it, once per app launch (the server counts once per viewer a day anyway; `consumer-premier-ad-record`). Business › Premier shows Shown and Opened. Only a Pro or Max place in an ad slot moves the counters.
- Owner copy names where the place shows up, never reach in kilometres, because reach depends on Admin settings.

## What owners and guests read

No multiplier reaches a reader: no screen, landing page or Stripe line names one.

- **The plans** read Free "Shows up as usual", Pro "Shows up higher", Max "Shows up highest" (es-MX "Aparece como siempre · más arriba · hasta arriba", pt-BR "Aparece como sempre · mais acima · no topo"): on Business › Premier (`apps/web-business/src/i18n/locales/premier/`), the phone's Upgrade page (`upgrade.perk.*`), the add-a-place plan lines (`search.paid.plan.*.line`), the landing page's pricing table and `/pricing`, and Stripe's Checkout line (`refillPerk` in `_shared/premier/premier-purchase.ts`).
- **The mark.** A Pro or Max place is marked with a small **Promoted** label (es-MX "Promocionado", pt-BR "Promovido"): the gold pill on Home and Search cards, the place screen's first fact, Search's result rows (phone key `place.promoted`), and place-profile's `PremierBadge` and profile facts (`PROMOTED_LABEL`); a Premier pin on the map ([The Map](../map/the-map.md)). Never a level. Google-only rows never carry it.
- Business › All, the Premier tab and its plan cards say "marked Promoted"; Free says "Not promoted" and "No Promoted label". The Business plan cards carry no level badge; the State card and Find results show chips Off · Pro · Max, and a tier the build does not know reads plain "Premier", never a wrong level.
- The ranking's multipliers (`PREMIER_FACTOR`, the Inorganic lanes' exponents) are internal; the score overlay keeps its debug words.

## Plans and prices

- Priced on Admin › Pricing (`platform_prices`, columns `premier_pro_cents` and `premier_max_cents`, one US$ price each for every country) for `REFILL_PACK_DAYS` = 365. `REFILL_PACK_CENTS` is the seed and the fallback when the row cannot be read. Admin › Pricing refuses a save where Pro costs the same as Max or more (`premierOrderBroken`).
- Each Admin › Pricing save of Pro or Max also makes a yearly Stripe Price ("Mesita Premier Pro", "Mesita Premier Max") and stores its id ([The Stripe catalog](../pricing/stripe-catalog.md)). The one-time years do not charge it; the subscription start does.
- A one-time year is one Stripe Checkout `payment` on Mesita's own account, in USD, card only: no subscription, no invoice, no saved card, nothing renews by itself. Every amount a person or Stripe reads carries the currency ("US$100"), never a bare "$", which reads as pesos in Mexico.
- Doors that charge read prices strictly (`premierPackForCharge`): a failed read answers 503 `prices_unavailable`, opens nothing, and each start logs the amount; no door reads the place's country to price it. Doors that only show a price fall back to the seed.
- **With both flags off** a door sells the full year only, and Max over a running Pro is refused `upgrade_needed`.
- **Three kinds** with `genesis_premier_plans` on, named by the server from the place's days: **new**, a year of Pro or Max at the full price; **upgrade**, Pro to Max for the difference on the Pro days left, the end date unchanged, at today's prices; **renew**, a year of the same plan at the full price, queued behind the running one. Upgrades only go up: Pro while Max runs or is queued is refused `downgrade`. The queue holds at most 731 days, a running year and one renewal; a second renewal is refused `cap_reached`.
- A referral code takes 10% off at each door only while `genesis_partners` is on (off, a sent code is refused `partner_codes_off`), and never grants days by itself ([Referrals](../referrals/README.md)). Mesita's other money from a place is in [Credits](../credits/README.md).

## Who may buy, and where

- **Who**: while nobody owns the place, any signed-in guest; once it is claimed, only its owner. Every other buyer is refused 403 `owner_only`. The owner inherits the plan and the days already paid. With `premier_subscriptions` on, only the verified owner buys at all: Upgrade on an unclaimed place starts the claim first ([Upgrade through the claim](upgrade-via-claim.md)).
- **Three doors**, all priced and refused by the same server code (`startRefill` in `_shared/premier/refill-checkout.ts`): the add-a-place checkout ([Premier at add](at-add.md)), the place screen's Upgrade page in the guest app, and Mesita Business › Premier.
- **Business › Premier** shows the place's level, the plan days running and queued (who bought them, until when: "Bought" or "Bought by a guest"), and its ad impressions and taps; `business-premier-get` is that read, and with both flags off it is read-only and `business-premier-start` answers 404 `not_available`.
- **With `genesis_premier_plans` on** the owner buys there too: `business-premier-start` (Google sign-in only) takes `{place_id, tier, return_url}`, where `return_url` must be the place's Premier page (`/places/<id>/premier`), and answers 403 `owner_only` to an editor or a Google account with no seat, before any purchase row or Stripe call. `business-premier-get` (optional `session_id`) then first settles the caller's own open purchases at the place, and adds `plans: true`, the current `plan` with its end date, both `packs` with kind, amount, currency and end date (an editor sees them `owner_only`), the no-refunds line, and `purchase` for a Checkout return. An owner who signs in by phone buys from the place screen in the guest app under the same rule.

## The level

- `places.premier_tier` (0 · 1 · 2; 1 = Pro, 2 = Max on the wire and in the DB) is the higher of two sources: the running plan days in `place_manual_premier`, Max days before Pro, and the place's live yearly subscription in `premier_subscriptions` ([Premier subscriptions](subscriptions.md#the-level)). With `premier_subscriptions` off no subscription row exists, so the level comes from the one-time years alone.
- `place_premier_recompute(place_id)` is its one writer, called by the `place_manual_premier` trigger, by every subscription row transition and by `place_premiers_recompute_due()` (pg_cron `recompute-premier`, every 5 min, over every place with a level, a year that just started, or a live subscription row), never by a hand or the webhook.
- **Stored names**: the wire keeps the key `boost_tier` (`PLACE_DB_COLUMN` maps it), and the wire tiers `boost_2x` · `boost_5x` and `_shared/premier/boost.ts` keep theirs. Tables, wire keys and some EF names say refill: `consumer-premier-refill-start` · `consumer-premier-refill-get`. The others say Premier: `business-premier-get`, `business-premier-start`, and `cron-premier-sync` (pg_cron job `sync-premier`). Premier has no codes of its own.
