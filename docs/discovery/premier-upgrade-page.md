# The Upgrade page

The guest app's door to [Premier](premier.md): `apps/mobile/src/app/place/[id]/upgrade.tsx`, `features/place/screens/upgrade-screen.tsx` and `features/place/premier.ts`. Every amount, date, refusal and outcome line comes from `consumer-premier-refill-get` and `-start` ([Premier purchases](premier-purchases.md)); the app never computes money.

## Who sees it

- The place screen's ⋯ menu holds **Upgrade**, above Claim this business (MESITA-6568; it was a fifth tile in the top row), and opens the page only for a viewer who may buy: any signed-in guest while nobody owns the place, and only its owner once it is claimed. The place read's `can_upgrade` is false for every other viewer, whose menu shows no Upgrade, and the start answers them 403 `owner_only`. The menu exists only on Mesita places. On the guest web the same row opens `/app`.
- Signed out, the buttons are off and the page says to sign in to upgrade this place.
- Home's **Upgrade your place** reaches it through Find your place (MESITA-6469): an owner lands here with `?flow=`; anyone else goes to the claim first ([Upgrade through the claim](premier-upgrade-via-claim.md)).

## What it shows

- **The lead**: one year of visibility; "Anyone can buy this for it." follows only once the plans read answers owner `none`. While the read is out the lead stands alone.
- **The plans** (with `genesis_premier_plans` on): the current plan with its end date, then only what the server sells next: on Free a year of Pro or of Max; on Pro, Max for the difference with the same end date, and Renew Pro; on Max, Renew Max. Each row names the plan and what it gives ("Shows up higher", "Shows up highest") and its amount for one year, or until the end date for an upgrade. A plan the server refuses greys its button and shows its reason in its row. With the flag off, the three levels show side by side with the place's level marked Now, and lines say what lifts the place now and until when, by tier.
- **"Until"** is the end of the days of the running plan, carried through a renewal queued right behind them and never past a gap (`runningEnd`).
- **The small print** says the money only: the place's no-refund line (Admin › Offers keeps it in English and Spanish; a Portuguese reader reads the default in Portuguese) and the terms: one year, charged once by Stripe in US dollars, no renewal, bought days start after the days running.
- **The ownership box**, from the read's `owner` (none · you · other, never who): for none and you it opens Claim on the app's Business side (`openBusinessClaim`, as does **Is this your business?** in the ⋯ menu), which sends an owner straight to the place and shows anyone else the claim form; for other it says the business has an owner and gives Mesita's phone number (`MESITA_PHONE`, a placeholder until Pato gives the real line). It never shows the owner's email.
- On a claimed place every viewer but the owner who reaches the page sees "The owner manages this plan" and no button, shown only when the plans read agrees (owner `other`, or every pack refused `owner_only`); a failed read shows that plans can't be shown right now, with Try again.

## Buying

- On a press the page reads `consumer-premier-refill-get` again and opens Checkout only when the pack still has the amount, currency, kind and availability on its button and ends on the same day (`samePack`; a first year ends now() + 365 days on the server, so the end compares by day). Otherwise the row shows the new amount and the page says the amount is now X, check it and press again.
- Then, with no flow yet, the press asks `consumer-premier-upgrade-start` what comes next (MESITA-6467): `claim` opens the Business side's claim with the flow and stops; `tier` goes on to Checkout with the flow; someone else's place reads `upgrade.refused.place_managed_by_owner`. A verified claim comes back to `/place/<id>/upgrade?flow=<flow_id>`, whose press goes straight to Checkout on that flow ([Upgrade through the claim](premier-upgrade-via-claim.md)).
- Checkout returns with `?refill=<session>`: the page settles it and toasts the server's line, asking again every 2.5 s for up to 20 s while the purchase is still open (`REFILL_POLL_MS`, `REFILL_POLL_FOR_MS`).
- The Referral code field (`partner-code-field.tsx`, [Referrals](../referrals/README.md)) starts with the place's saved code when the reader is its live owner and the code checks ok now (the read's `saved_code` with `status: "ok"`, MESITA-6554; a dead one leaves the field empty and the start skips it): it is checked as typed, its line adds "Saved for this place", and a cleared field keeps Pay off, since the start would apply the saved code anyway ([The saved code](../referrals/saved-code.md)).
- Every word on the page is in the `upgrade.*` catalogs in English, Spanish and Portuguese; dates read in the guest's language.

**History.** The page was a web sheet on the place screen (MESITA-3201) until `apps/web-consumer` was deleted (MESITA-6289); the phone page carries its rules.
