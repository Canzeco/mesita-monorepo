# The deal

A referral code takes **20% off** what a place pays Mesita to be created and for its **first Premier purchase** (Pato, 2026-12-11, MESITA-6759), and its referrer earns 50% of what the payment actually charged, the place's part and the Premier part alike (Pato, 2026-12-14, MESITA-6902). With a code, creating a place costs US$16 instead of US$20 and its referrer earns US$8; Premier, bought on its own (MESITA-7219), costs US$160 instead of US$200 and earns US$80. Stripe's fee comes out of Mesita's half (the commission is 50% of the gross charge). Payouts go through Stripe Connect, with Stripe's own automatic onboarding (identity check and bank account) and no approval by Mesita. Everything is behind `genesis_partners`, off in production ([Referrals](README.md)).

- **First Premier purchase only.** A code counts only while the place has never paid for Premier in this Stripe mode, on its own (`premier_refill_purchases`) or with the add (`place_creation_payments` with a plan). A paid year that was refunded still counts as a purchase. A later year refuses a typed code with `code_first_only` and skips a saved one (`_shared/premier/first-purchase.ts`).
- **Own code allowed.** A referrer may pay with their own code, for a place they own too (Pato, 2026-12-11, MESITA-6698); the check never answers `own_code`, a word kept only for old clients (`_shared/partners/code.ts`). So an owner who creates their own place with their own code pays US$16 and earns US$8 back.
- **Creating a place earns too.** The commission is 50% of the whole charge. A code on the place alone earns 50% of the place's discounted price. A plan refunded because it could not start leaves 50% of the place's part.

- **Every door takes a code.** The phone app, the Business Console's Add and claim, and mesita.ai with no sign-in. The 20% comes off the whole payment.
- **With `premier_subscriptions` on, only adding a place takes a code.** An upgrade, a renewal or any later subscription for a place that already exists refuses a code with `partner_codes_off` ([Premier at add](../premier/at-add.md)).
- **With `premier_subscriptions` off (today), a Premier year bought later takes a code too**, from the phone's Upgrade page or the Business Console's Premier page, as long as it is the place's first Premier purchase.
- **What never takes a code.** Voucher sales and Pay Bill. That money is the place's own, charged on the place's Stripe account, so Mesita has nothing to discount.
- **Each purchase stands alone.** The referrer earns on the charge the code discounted, never on a later year. No code, no commission.

**Worked example.** A first Premier lists at US\$200; with a code it charges US\$160. The referrer earns US\$80 (50% of US\$160); Mesita keeps US\$80 and pays Stripe's fee from it. Adding a place with a code charges US\$16 and earns US\$8.
