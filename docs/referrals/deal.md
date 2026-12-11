# The deal

A referral code takes 10% off a payment a place makes to Mesita, and its referrer earns 50% of what that payment actually charged. Which payments take a code depends on a second flag, `premier_subscriptions` (the yearly-subscription pricing plan, off in production today).

- **At add, a code goes with Premier only (MESITA-6697).** "Add place with Premier" takes a code and its 10% comes off the Premier part, never the place's US$1 (US$1 + US$108); "Add place" alone refuses a code with `code_needs_premier`.
- **With `premier_subscriptions` on, only adding a place takes a code.** The code works on the purchase that adds a place with Premier. Its 10% comes off that first charge only; a Pro or Max year then renews at its full price. An upgrade, a renewal or any later subscription for a place that already exists refuses a code with `partner_codes_off` ([Premier at add](../premier/at-add.md)).
- **With `premier_subscriptions` off, Premier packs take a code too.** Adding a place still takes one. So does the one-time Premier year bought later (a new year, a Pro-to-Max upgrade, a renewal), from the phone's Upgrade page or from the Business Console's Premier page. Those packs stop being sold when the flag turns on.
- **What never takes a code.** Voucher sales and Pay Bill. That money is the place's own, charged on the place's Stripe account, so Mesita has nothing to discount.
- **The web add takes no code.** An anonymous add of a place on mesita.ai sells the place only and refuses a code with `sign_in` (it needs the app). The Business Console's Add and claim never sends one.
- **Each purchase stands alone.** The referrer earns on the charge the code discounted, never on a later renewal. No code, no commission.

**Worked example.** A plan listed at MX\$10,000 and paid with a code costs MX\$9,000. The referrer earns MX\$4,500 (50%), and Mesita keeps MX\$4,500 before Stripe's fee.
