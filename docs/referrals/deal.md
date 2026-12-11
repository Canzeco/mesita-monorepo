# The deal

A referral code takes 10% off a place's **first Premier purchase**, and its referrer earns 50% of what that Premier purchase actually charged (Pato, 2026-12-11, MESITA-6698): Premier at US$120 costs US$108 with a code, and the referrer earns US$54. Stripe's fee comes out of Mesita's half (the commission is 50% of the gross charge). Payouts go through Stripe Connect, with Stripe's own automatic onboarding (identity check and bank account) and no approval by Mesita. Everything is behind `genesis_partners`, on in production since 2026-12-11 (MESITA-6734).

- **First Premier purchase only.** A code counts only while the place has never paid for Premier in this Stripe mode, on its own (`premier_refill_purchases`) or with the add (`place_creation_payments` with a plan). A paid year that was refunded still counts as a purchase. A later year refuses a typed code with `code_first_only` and skips a saved one (`_shared/premier/first-purchase.ts`).
- **Own code allowed.** A referrer may pay with their own code, for a place they own too; the check no longer answers `own_code`.
- **Adding a place pays nothing.** The add's US$1 is never discounted and never earns: on "Add place with Premier" the commission is 50% of the Premier part only.

- **At add, a code goes with Premier only (MESITA-6697).** "Add place with Premier" takes a code and its 10% comes off the Premier part, never the place's US$1 (US$1 + US$108); "Add place" alone refuses a code with `code_needs_premier`.
- **With `premier_subscriptions` on, only adding a place takes a code.** The code works on the purchase that adds a place with Premier. Its 10% comes off that first charge only; a Pro or Max year then renews at its full price. An upgrade, a renewal or any later subscription for a place that already exists refuses a code with `partner_codes_off` ([Premier at add](../premier/at-add.md)).
- **With `premier_subscriptions` off (today), a Premier year bought later takes a code too**, from the phone's Upgrade page or the Business Console's Premier page, as long as it is the place's first Premier purchase.
- **What never takes a code.** Voucher sales and Pay Bill. That money is the place's own, charged on the place's Stripe account, so Mesita has nothing to discount.
- **The web add takes no code.** An anonymous add of a place on mesita.ai sells the place, or the place + Premier (MESITA-6756), and refuses a code with `sign_in` (a code needs an account, in the app). The Business Console's Add and claim never sends one.
- **Each purchase stands alone.** The referrer earns on the Premier charge the code discounted, never on a later year. No code, no commission.

**Worked example.** "Add place with Premier" with a code charges US\$1 + US\$108 = US\$109. The referrer earns US\$54 (50% of US\$108); Mesita keeps US\$55 and pays Stripe's fee from it.
