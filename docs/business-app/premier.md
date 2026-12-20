# Premier

Premier (`/places/<id>/premier`, `PremierPanel.tsx`; its cards are siblings: `PlanTiers.tsx` with `Tier.tsx`, `UpgradesCard.tsx`, `SubscriptionAction.tsx`, and the plan words in `premier-plans.ts`) is the plan page: it shows the place's visibility plan and lets the owner subscribe to it. A place is Free or Premier (one plan, US$200 a year, MESITA-6902); Premier shows the place higher on Home and Search, with a Premier tag for guests. Max is retired: no card sells it, and a place keeps the Max days it bought until they run out. What the plans are, how they are priced, bought, renewed and ranked is [Premier](../premier/README.md); this file is the page.

## What it shows

No numbers on top. **Free · Premier** sit side by side, stacked where the page is too narrow for two (MESITA-7106): each with its price, its period, its button and what it gives as a checklist, lined up across the two. Free is a white card; Premier is a dark card (`#141414`) with a gold button. The running plan reads "Current plan". The perks are design A (Pato, MESITA-7468: "keep it cleaner … the perk is just more visibility on the app", "that and the premier tag"), each a bold lead over one sentence. Free has one: "Your place on Mesita", on Home, Search and the Map. Premier has two: "More visibility" (the place shows higher on Home and Search) and "The Premier tag" (guests see it on the place everywhere in the app). No "Everything in Free". The phone's Premier screen lists the same. Nothing is said twice: the header says what Premier does, so under the cards there is only the configured no-refunds line, in the reader's language. The header wears "Until <date>" while a plan runs. Then, when there are any, the **Upgrades** table: the plan days running and queued, a table from `sm` and stacked rows below it; a row the owner bought reads "Bought".

Every level, date, amount and count comes from `business-premier-get`. Sentences come from the console's `premier` catalogs; plan names, buttons and labels stay English.

## Who may buy

Only the owner. An editor or a viewer sees the plan and "Only the owner manages the plan." with no button. Once the place is subscribed, only the owner whose card pays manages the renewal; another owner or an editor reads "Only the owner who pays the subscription manages it."

## Two modes

**Show only** (`genesis_premier_plans` off). The page is read-only and the start answers 404. One line says anyone can buy Premier for the place in the Mesita app, and the Premier card shows its price from the read's `catalog` (`[{ tier, days, price_cents, currency }]`, priced from Admin › Pricing) with "Guests buy it for this place in the Mesita app." where the button would be.

**The subscription** (`genesis_premier_plans` on; MESITA-7478). What the owner buys here renews every year ([Premier subscriptions](../premier/subscriptions.md)); the one-time year is the guest app's. The read adds `subscribe` (what the button would do: `available` or a refusal `code`, the yearly price, and `first_charge_at` when the place has paid days left) and `subscription` (the place's live one: `status`, `renews`, `period_end`, `mine`, `stop_reason`, and `invoice_url` for a failed renewal). The Premier card shows the price "per year", one line and one button:

| The place | The line | The button |
|---|---|---|
| Not subscribed | "Renews every year. Cancel any time." | **Subscribe** |
| Not subscribed, paid days left | "Your card is first charged on \<date>, when the paid days end. Then every year." | **Subscribe** |
| Subscribed | "Renews on \<date>." | **Cancel renewal** |
| Renewal off | "It won't renew. Premier stays until \<date>." | **Keep renewing** (only when the owner turned it off) |
| A renewal failed | "The renewal payment failed. Premier ends unless it is paid." | **Pay now** (Stripe's page), **Cancel renewal** |
| The payer no longer owns the place | "It won't renew: the owner who paid no longer owns this place." | none |

Subscribe calls `business-premier-start` with this page as `return_url` and goes to Stripe Checkout; a refusal shows in a red box. Back from Checkout (`?refill=`), the purchase's line shows ("Waiting for payment", "Subscribed: Mesita Premier, next charge \<date>") and the page reads again every 2.5 s for up to a minute until it settles, then drops `?refill=`. Cancel renewal asks once more in the card ("Premier stays until \<date> and then ends. Nothing is refunded." with **Keep it** and **Turn off renewal**) and calls `business-premier-renewal`.

## Referral codes

None here. A referral code is the one-time year's ([Referrals](../referrals/README.md)), so the page has no code field (MESITA-7478).

## The phone

The phone's Business › Premier screen (`apps/mobile/business/.../premier-screen.tsx`) reads the same function and sells nothing: it shows the level, the price and the paid days. It has no Subscribe or Cancel button; the owner subscribes on the web.

## Functions

`business-premier-get` (the read), `business-premier-start` (the subscription's Checkout), `business-premier-renewal` (renewal off and on). They share `_shared/premier/` with the guest doors. `/places/<id>/billing` redirects here.
