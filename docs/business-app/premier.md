# Premier

Premier (`/places/<id>/premier`, `PremierPanel.tsx`; its cards are siblings: `PlanTiers.tsx` with `Tier.tsx`, `SubscriptionCard.tsx`, `UpgradesCard.tsx`, `PartnerCode.tsx`, and the plan words in `premier-plans.ts`) is the plan page: it shows the place's visibility plan and lets the owner buy, upgrade or renew it. A place is Free or Premier (one plan, US$200 for a year, MESITA-6902); Premier shows the place higher on Home and Search, with a Premier tag for guests. Max is retired: no card sells it, and a place keeps the Max days it bought until they run out. What the plans are, how they are priced, bought, renewed and ranked is [Premier](../premier/README.md); this file is the page.

## What it shows

No numbers on top. **Free · Premier** sit side by side, stacked where the page is too narrow for two (MESITA-7106): each with its price, its period, its button and what it gives as a checklist, lined up across the two. Free is a white card; Premier is a dark card (`#141414`) with a gold button. The running plan reads "Current plan". Each lists three short lines (MESITA-7260). Free: the profile on Home, Search and the Map; reservations and guest payments; Activity and the team. Premier lists "Everything in Free", "Higher on Home and Search" and "Premier tag". Nothing is said twice: the header says what Premier does, so under the cards there is only the configured no-refunds line, in the reader's language. The header wears "Until <date>" while a plan runs. Then, when there are any, the **Upgrades** table: the plan days running and queued, a table from `sm` and stacked rows below it; a row the owner bought reads "Bought".

Every level, date, amount and count comes from `business-premier-get`. Sentences come from the console's `premier` catalogs; plan names, buttons and labels stay English.

## Who may buy

Only the owner. An editor or a viewer (or anyone every plan refuses as `owner_only`) sees the plan and "Only the owner manages the plan." with no button.

## Three modes

The page has three modes, set by flags.

**Show only** (`genesis_premier_plans` off). The page is read-only and the buy door answers 404. One line says guests can upgrade the place from the Mesita app, and the Premier card shows its price from the read's `catalog` (`[{ tier, days, price_cents, currency }]`, priced from Admin › Payments, the price a guest pays) with "Guests buy it for this place in the Mesita app." where the button would be.

**Plans for a year** (`genesis_premier_plans` on). Each plan is a year bought in one Stripe Checkout payment on Mesita's own account, with no renewal by itself. The read offers each pack with its kind and amount, and the Premier card carries the matching button: **Buy Premier** or **Renew Premier** (one more year, bought again by hand; nothing renews by itself). A plan the server refuses for a reason the owner can act on shows one grey line (cap reached, payment already open, payments unavailable). A button calls `business-premier-start` with this page as `return_url` and goes to Checkout; a refusal shows in a red box. Back from Checkout (`?refill=`), the purchase's line shows ("Waiting for payment", "Added: …") and the page reads again every 2.5 s for up to a minute until the purchase settles, then drops `?refill=`.

**Subscriptions** (`premier_subscriptions` on; dark, since Premier is sold one-time). Premier becomes a yearly Stripe subscription and packs stop selling. With none running, the Premier card says **Subscribe to Premier** (the same `business-premier-start`, opening a subscription Checkout) and "Renews every year until you turn renewal off." With one running, a card titled "Your Premier subscription" or "Your Max subscription" shows the renewal date, the yearly price, who pays (you or a guest), the **Renew every year** switch (`business-premier-renewal`), **Upgrade to Max** (prorated, only while the server still offers it to an owner paying for a level-1 plan) and **Manage card and invoices** (Stripe's Customer Portal, `business-premier-portal-start`). There is no downgrade: Max to Premier is renewal off, then Premier once Max ends. The rules are in [Premier](../premier/README.md).

## Referral codes

Off today: `genesis_partners` is off, so no field shows ([Referrals](../referrals/README.md)).

When the read says `partner_codes: true` (`genesis_premier_plans` and `genesis_partners` both on) and there is a plan to buy, an optional **Referral code** field sits in its own card under the plans. It upper-cases, strips spaces, caps at 15 characters and checks the code 450 ms after the last key through `business-partner-code-check` with the `place_id`, so the owner's own code reads "You can't use your own code". A valid code shows a tick and "20% off", and every button shows the price with the code (`with_code_cents`). A wrong code, one still checking, or a failed check shows its sentence and turns every button off.

**The saved code.** The first valid code is saved for the place (`save: true`), and the field gives way to the code itself: a green "20% off" box, **Change** and **Remove**. Premier then says "20% off with your saved code", and every Buy, Upgrade and Renew sends it; the server checks it again. A saved code that stopped working says why there and keeps the buttons off. Change opens the field with Cancel; Remove deletes the code without touching anything already paid. A failed read of the partner flag means no field, never a failed page. How codes and commissions work is [Referrals](../referrals/README.md).

## Functions

`business-premier-get` (the read), `business-premier-start` (Checkout for a pack or a subscription), `business-premier-renewal`, `business-premier-portal-start`, `business-partner-code-check`. They share the `_shared/premier/` flows with the guest and admin doors. `/places/<id>/billing` redirects here.
