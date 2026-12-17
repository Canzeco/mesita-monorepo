# What the stores let the phone app sell

The phone app sells two kinds of thing. **Credits** (vouchers, Pay Bill, Send Gift, Bid Credits) are spent on food in person at a restaurant, so both stores require them to be paid outside store billing, and the app uses Stripe. **Digital purchases** (the guest plan Mesita One, Premier for a place, a paid Add a place) are what both stores want on their own billing, and the app sends them to Stripe Checkout instead. That second part must move to store billing before a store submission (below). Mesita sells in Mexico, so the United States storefront exceptions do not apply. Neither store's in-app purchase is built.

## What the stores say (read 2026-12-04)

**App Store** ([Review Guidelines](https://developer.apple.com/app-store/review/guidelines/), section 3.1):

- Credits: 3.1.3(e) says goods and services consumed outside the app must be paid by a method other than in-app purchase, such as Stripe. The 3.1.1 rule that vouchers need in-app purchase covers only vouchers for digital goods, so credits stay on Stripe.
- Premier: 3.1.3(g) says buying advertisements shown in the same app ("boosts") must use in-app purchase, and 3.1.1(a) with the 3.1.3 intro forbid buttons, links or calls to action toward another way to pay outside the US storefront.
- Mesita One is a digital subscription under 3.1.1 and the same anti-steering rule. 3.1.3(b) lets an app honour items bought elsewhere only when they are also sold by in-app purchase, so it does not cover honouring a plan bought on the web.
- The risk is largest for Mesita One, which unlocks a feature in the app (the reservation cap); Premier mostly changes what other people see.

**Google Play** ([Payments policy](https://support.google.com/googleplay/android-developer/answer/9858738)):

- Credits: section 3 says Play billing must not be used for physical goods or services, so credits stay on Stripe.
- Premier and Mesita One: section 2 requires Play billing for in-app digital features, and section 4 forbids leading users to another payment method unless the developer is in an alternative billing or external offers program (sections 8 and 9), which Mesita is not.

## What the app does

In every build, on both platforms:

- **Credits** (Buy Credits, Pay Bill, Send Gift, Bid Credits) are paid by card through Stripe's native SDK, with Apple Pay and Google Pay where on ([The money screens](buy-and-pay-screens.md)).
- **Me › Plan** (`features/settings/screens/plan-screen.tsx`) is today only the Premier a guest pays for places (below), because Mesita One is off in the code (`MESITA_ONE_ON` in `features/reservations/reserve-plan.ts`). With it on, the page shows this month's use with its reset day, Free as one line, and the Mesita One card with the action the guest's plan calls for: Upgrade (Free), Renews · Cancel (paid), Keep (cancelled), or nothing (an operator's grant, or a payment still processing). The price is the server's. Upgrade opens Stripe Checkout in the in-app browser (`consumer-plan-start`). Under it sits the Premier a guest pays for places, as Premier Pro or Premier Max with its renewal toggle, or "Managed by the owner" after a claim ([Consumers](../consumers/README.md), [Premier](../premier/README.md)).
- **Reserve**, while Mesita One is on, offers the same Mesita One step to a guest at the monthly cap; a submit refused with `reservation_limit_reached` says the limit is reached and offers "See your plan" ([Reservations](../reservations/README.md)).
- **The place screen** has Upgrade in the menu its Claim tile and its dots open. It opens the Upgrade page (`place/[id]/upgrade`): a year of Premier for the place (US$200), one Stripe Checkout payment.
- **Add a place** charges through Stripe Checkout while Admin's "Charge to add a place" is on ([The money screens](buy-and-pay-screens.md)).
- **The Business side's Premier page** sells nothing: where the web has Buy, Upgrade or Renew, the phone shows the web's non-buyer line ([Two sides](business-side.md)).

## Open risk

The three digital purchases (Mesita One once `MESITA_ONE_ON` is turned on, Premier's Upgrade, a paid Add a place) go through Stripe Checkout inside the app. Under the reading above, both stores want their own billing for these, or no offer at all. Pato decided on 2026-12-17: Add a place (US$20) and Premier (US$200) are sold by in-app purchase on both stores, Mesita absorbing the commission (Apple 15% in the Small Business Program, else 30%; Google 15% on the first US$1M a year in Mexico). It is not built (MESITA-7222) and must be before a store submission. The listing's payment answers ([The store listings](store-listing.md)) must match it.
