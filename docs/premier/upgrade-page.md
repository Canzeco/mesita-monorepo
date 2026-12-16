# The Upgrade page

The Upgrade page is the guest app's door to Premier: a place's page where a signed-in guest (or the place's owner) buys a year of Premier (US$200, the live price from Admin › Payments, one time, never renewing; Max is retired). It shows what the place has now, what the server sells next and at what price, and sends the press to Stripe Checkout. Every amount, date, refusal and outcome line comes from `consumer-premier-refill-get` and `consumer-premier-refill-start` ([One-time purchases](purchases.md)); the app never computes money. Code: `apps/mobile/consumer/src/app/place/[id]/upgrade.tsx`, `features/place/screens/upgrade-screen.tsx`, `features/place/premier.ts`. mesita.ai has its own Upgrade page for a place, which sells the same year with no sign-in through its own two functions (MESITA-6904): [A place on the web](../guest-web/place.md#the-upgrade-page).

## Who reaches it

- The place screen has **Upgrade** twice, for every viewer, on every Mesita place, claimed or not: the fifth tile, beside Share, and a row of the ⋯ menu, above Claim this business. The tile is never hidden and never says Claim.
- Signed out, the buttons are off and the page says to sign in to upgrade this place.
- Home's **Upgrade your place** reaches it through Find your place: with the one-time sale (`premier_subscriptions` off) everyone lands here; with subscriptions on, an owner lands here with `?flow=` and anyone else goes to the claim first ([Upgrade through the claim](upgrade-via-claim.md)).

## A place already upgraded

A claimed place (`owner` you or other) with Premier running (`level` above 0) opens on one short state, `isAlreadyUpgraded`: "This place is already upgraded", until when, and what Premier gives. While the server sells one more year to a signed-in reader, a **Buy one more year** link opens the plans below; nothing about the purchase changes. While a payment is being confirmed, or after an error, the full page shows. A Premier place nobody owns shows the plans. mesita.ai does the same.

## What it shows

- **The lead**: "Show this place more on Mesita. Anyone can buy this for it.", on every place.
- **The plans.** With `genesis_premier_plans` off (production today), Free and Premier side by side, the place's level marked Now, with lines saying what lifts the place now and until when. With it on: the current plan and its end date, then only what the server sells next. On Free, a year of Premier; on Premier, Renew Premier; a place with old Max days is offered nothing until they end (`SOLD_TIERS` in `features/place/premier.ts`). Each row names the plan, what it gives ("Shows up higher") and its amount. A plan the server refuses greys its button and shows the reason in its row.
- **"Until"** is the end of the running plan's days, carried through a renewal queued right behind them and never past a gap (`runningEnd`).
- **The small print**: the place's no-refund line (Admin › Payments keeps it in English and Spanish; a Portuguese reader reads the default in Portuguese) and the terms: one year, charged once by Stripe in US dollars, no renewal, bought days start after the days running.
- **The ownership box**, from the read's `owner` (none · you · other, never who). For none and you it opens Claim on the app's Business side (`openBusinessClaim`, as does **Is this your business?** in the ⋯ menu), which sends an owner straight to the place and anyone else to the claim form. For other it says the business has an owner and gives Mesita's phone number (`MESITA_PHONE`, still a placeholder number in `upgrade-screen.tsx`). It never shows the owner's email.
- A claimed place sells to everyone like any other (MESITA-6931); the ownership box only says who runs it. The tier press's `consumer-premier-upgrade-start` answers `tier` for every place while the one-time sale runs. A failed read says plans can't be shown right now, with Try again.

## Buying

1. **Re-read.** On a press the page reads `consumer-premier-refill-get` again and opens Checkout only when the pack still has the amount, currency, kind and availability on its button and ends on the same day (`samePack`). Otherwise the row shows the new amount and the page asks the guest to check it and press again.
2. **The flow.** With no flow yet, the press asks `consumer-premier-upgrade-start` what comes next: `claim` opens the Business side's claim with the flow and stops; `tier` goes on to Checkout with the flow; someone else's place reads `upgrade.refused.place_managed_by_owner`. A verified claim comes back to `/place/<id>/upgrade?flow=<flow_id>`, whose press goes straight to Checkout ([Upgrade through the claim](upgrade-via-claim.md)).
3. **Return.** Checkout returns with `?refill=<session>`. The page settles it and toasts the server's line, asking again every 2.5 s for up to 20 s while the purchase is still open (`REFILL_POLL_MS`, `REFILL_POLL_FOR_MS`).

**The referral code field** (`partner-code-field.tsx`, [Referrals](../referrals/README.md)) starts with the place's saved code when the reader is its live owner and the code checks ok now (the read's `saved_code` with `status: "ok"`). It is checked as typed, its line adds "Saved for this place", and a cleared field keeps Pay off, since the start would apply the saved code anyway.

Every word is in the `upgrade.*` catalogs in English, Spanish and Portuguese; dates read in the guest's language.
