# 12. What the stores let the phone app sell

The phone app shows two kinds of purchase: credits (vouchers, Pay Bill, Send Gift, Bid Credits), spent on food in person at a restaurant, and digital purchases (Premier for a place, the guest plan Mesita One, a paid Add a place). Mesita sells in Mexico, so the United States storefront exceptions do not apply. Neither store's own in-app purchase is built.

## What the stores say (read 2026-12-04)

**App Store** ([App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/), section 3.1). Credits: 3.1.3(e) says goods and services consumed outside the app must be paid with a method other than in-app purchase, such as Stripe; the 3.1.1 rule that vouchers need in-app purchase covers only vouchers redeemed for digital goods, so credits stay on Stripe. Premier: 3.1.3(g) says buying advertisements shown in the same app ("boosts") must use in-app purchase, and 3.1.1(a) and the 3.1.3 intro forbid buttons, links or other calls to action toward another way to pay outside the United States storefront. Mesita One is a digital subscription under 3.1.1 and the same anti-steering rule. 3.1.3(b) lets an app honour items bought on other platforms or the web only when those items are also offered as in-app purchases, so it does not cover the app honouring a plan bought on the web. The risk is largest for Mesita One, which unlocks a feature in the app (the reservation cap); Premier mostly changes what other people see.

**Google Play** ([Payments policy](https://support.google.com/googleplay/android-developer/answer/9858738)). Credits: section 3 says Google Play billing must not be used for physical goods or physical services, so credits stay on Stripe. Premier and Mesita One: section 2 requires Google Play billing for in-app digital features and services, and section 4 forbids leading users to another payment method (links, buttons, webviews, messages) unless the developer is enrolled in an alternative billing or external offers program (sections 8 and 9), which Mesita is not.

## What the phone app does

In every build, on both platforms:

- **Credits** (Buy Credits, Pay Bill, Send Gift, Bid Credits) are paid by card through Stripe's native SDK, with Apple Pay and Google Pay where on.
- **Me › Plan** (`features/settings/screens/plan-screen.tsx`) shows this month's use with the reset day, Free as one line, and the Mesita One card with the action the guest's plan calls for: Upgrade (Free), Renews · Cancel (paid), Keep (cancelled), or nothing (an operator's grant, or a payment still processing). The price is the server's. Upgrade opens Stripe Checkout in the in-app browser (`consumer-plan-start`). Under it sits the Premier a guest pays for places, as Premier Pro or Premier Max with its renewal toggle, or "Managed by the owner" after a claim.
- **Reserve** offers the same Mesita One step to a guest at the monthly cap; a submit the server refuses with `reservation_limit_reached` says the limit is reached and offers "See your plan".
- **The place screen** has four grey tiles (Save, Maps, Contact, Share); Upgrade is a row of the dots menu, shown where the place read's `can_upgrade` allows. It opens the Upgrade page (`place/[id]/upgrade`): a year of Pro or Max for the place, one Stripe Checkout payment.
- **Add a place** charges through Stripe Checkout while Admin's Charge to add a place is on ([17. Buy Credits and Pay Bill](mobile-app-buy-and-pay-screens.md)).
- **The Business side's Premier page** sells nothing: where the web has Buy, Upgrade or Renew, the phone shows the web's non-buyer line ([13. Two sides](mobile-app-business-side.md)).

**Open risk.** The three digital purchases above (Mesita One, Premier's Upgrade, a paid Add a place) go through Stripe Checkout inside the app. Under the reading above, both stores want their own billing for these, or no offer at all. This is unresolved and Pato's to decide before a store submission.
