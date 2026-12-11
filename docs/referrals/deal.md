# The deal

A referral code takes **20% off** what a place pays Mesita to be created and for its **first Premier purchase** (Pato, 2026-12-11, MESITA-6759), and its referrer earns 50% of what the Premier part actually charged (MESITA-6698). With a code, creating a place costs US$8 instead of US$10, the place with Premier US$104 instead of US$130, and Premier alone US$96 instead of US$120; on either Premier purchase the referrer earns US$48. Stripe's fee comes out of Mesita's half (the commission is 50% of the gross charge). Payouts go through Stripe Connect, with Stripe's own automatic onboarding (identity check and bank account) and no approval by Mesita. Everything is behind `genesis_partners`, on in production since 2026-12-11 (MESITA-6734).

- **First Premier purchase only.** A code counts only while the place has never paid for Premier in this Stripe mode, on its own (`premier_refill_purchases`) or with the add (`place_creation_payments` with a plan). A paid year that was refunded still counts as a purchase. A later year refuses a typed code with `code_first_only` and skips a saved one (`_shared/premier/first-purchase.ts`).
- **Own code allowed.** A referrer may pay with their own code, for a place they own too; the check no longer answers `own_code`.
- **Creating a place earns nothing.** A code discounts it, but the commission is 50% of the Premier part only. A code on the place alone records a commission of zero, which is void.

- **Every door takes a code (MESITA-6759).** The phone app, the Business Console's Add and claim, and mesita.ai with no sign-in, on the place alone or with Premier. The 20% comes off the whole payment.
- **With `premier_subscriptions` on, only adding a place takes a code.** The code works on the purchase that adds a place with Premier. Its 20% comes off that first charge only; a Pro or Max year then renews at its full price. An upgrade, a renewal or any later subscription for a place that already exists refuses a code with `partner_codes_off` ([Premier at add](../premier/at-add.md)).
- **With `premier_subscriptions` off (today), a Premier year bought later takes a code too**, from the phone's Upgrade page or the Business Console's Premier page, as long as it is the place's first Premier purchase.
- **What never takes a code.** Voucher sales and Pay Bill. That money is the place's own, charged on the place's Stripe account, so Mesita has nothing to discount.
- **Each purchase stands alone.** The referrer earns on the Premier charge the code discounted, never on a later year. No code, no commission.

**Worked example.** The place with Premier and a code charges US\$8 + US\$96 = US\$104. The referrer earns US\$48 (50% of US\$96); Mesita keeps US\$56 and pays Stripe's fee from it.
