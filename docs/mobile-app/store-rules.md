# What the stores let the phone app sell

The phone app sells two kinds of thing. **Credits** (vouchers, Pay Bill, Send Gift, Bid Credits) are spent on food in person at a restaurant, so both stores require them to be paid outside store billing, and the app uses Stripe. **Digital purchases** (the guest plan Mesita One, Premier for a place, a paid Add a place) are what both stores want on their own billing, and the app sends them to Stripe Checkout instead. That second part must move to store billing before a store submission (below). Mesita sells in Mexico, so the United States storefront exceptions do not apply. Neither store's in-app purchase is live: the server half is built dark (below).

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
- **Me › Plan** (`features/settings/screens/plan-screen.tsx`) draws nothing today, because Mesita One is off in the code (`MESITA_ONE_ON` in `features/reservations/reserve-plan.ts`). With it on, the page shows this month's use with its reset day, Free as one line, and the Mesita One card with the action the guest's plan calls for: Upgrade (Free), Renews · Cancel (paid), Keep (cancelled), or nothing (an operator's grant, or a payment still processing). The price is the server's. Upgrade opens Stripe Checkout in the in-app browser (`consumer-plan-start`). ([Consumers](../consumers/plan.md)).
- **Reserve**, while Mesita One is on, offers the same Mesita One step to a guest at the monthly cap; a submit refused with `reservation_limit_reached` says the limit is reached and offers "See your plan" ([Reservations](../reservations/README.md)).
- **The place screen** has Upgrade in the menu its Claim tile and its dots open. It opens the Upgrade page (`place/[id]/upgrade`): a year of Premier for the place (US$200), one Stripe Checkout payment.
- **Add a place** charges through Stripe Checkout while Admin's "Charge to add a place" is on ([The money screens](buy-and-pay-screens.md)).
- **The Business side's Premier page** sells nothing: where the web has a purchase button, the phone shows the web's non-buyer line ([Two sides](business-side.md)).

## Open risk

The three digital purchases (Mesita One once `MESITA_ONE_ON` is turned on, Premier's Upgrade, a paid Add a place) go through Stripe Checkout inside the app. Under the reading above, both stores want their own billing for these, or no offer at all. Pato decided on 2026-12-17: Add a place (US$20) and Premier (US$200) are sold by in-app purchase on both stores, Mesita absorbing the commission (Apple 15% in the Small Business Program, else 30%; Google 15% on the first US$1M a year in Mexico). The server half is built dark (below); the products, the keys, the phone's sheet and the sandbox purchases wait on MESITA-7222, and all of it must be on before a store submission. The listing's payment answers ([The store listings](store-listing.md)) must match it.

## Store billing, built dark

Behind the `store_purchases` flag, off ([Feature flags](../operations/feature-flags.md)). With it off the phone sells exactly as today.

- **The products.** Two consumables in both stores: `place_add` (US$20) and `premier_year` (US$200). Premier is one payment for one year, never a subscription, so it is a consumable too. The server's list is `STORE_PRODUCTS` in `_shared/store/store-purchase.ts`.
- **The receipt.** After the store's sheet sells, the phone sends `{ store, product, receipt }` to `consumer-store-purchase-verify`. The server checks the store's signature, then inserts one `store_transactions` row keyed by the store and the store's transaction id before anything is granted, so a receipt sent twice grants once and another guest's transaction is refused (`not_yours`).
- **Refunds.** `webhook-apple-store-event` (App Store Server Notifications V2) and `webhook-google-play-event` (Play's Real-time developer notifications over Pub/Sub) move a row to `refunded` once and take the grant back, as a Stripe refund does. A repeat changes nothing.
- **What answers today.** Flag off: every door answers 404 `not_available` before any read or write, and a store notice is delivered again later. Flag on without the store keys: 503 `not_configured` with the missing secret names (Apple `APPLE_IAP_BUNDLE_ID`, `APPLE_IAP_ISSUER_ID`, `APPLE_IAP_KEY_ID`, `APPLE_IAP_PRIVATE_KEY`; Google `GOOGLE_PLAY_PACKAGE_NAME`, `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`, `GOOGLE_PLAY_PUBSUB_AUDIENCE`). Keys set: 503 `not_built`, because no receipt is ever trusted unchecked.

**What waits.** MESITA-7222 (Pato): the store agreements, the Small Business Program, the two products, the store server keys and the testers. Then an agent writes, against those sandbox purchases: the signature checks (Apple's signed transaction, whose certificate chain ends at Apple's root; Google's purchase read), the grant (the purchase row the phone names as the store's account token, then the same add and Premier year the Stripe payment runs, once per store transaction), the phone's store sheet (a native library, so a new native build) and the store's price on the page. The test guest is refused at the receipt door (`buy`).
