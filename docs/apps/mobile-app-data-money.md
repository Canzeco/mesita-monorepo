# 7.1 Data: money

How the phone app handles amounts and the money rules it shares with the server. The rest of the data layer is [7. Data](mobile-app-data.md).

Amounts are integer cents end to end and are formatted with `Intl`. What a guest is charged, receives or holds is always the server's number: the app shows it and never works it out. Shared rules are used for display only: which offers a place sells and their labels, a basket's preview line before the server answers, whether a place is open, which reservation times to offer.

**Reservation times.** Every reservation time reads in the place's time zone (`whenLine` through place-time's `placeTz`, Mexico City when the place has none), never the phone's. Reserve and Reschedule share one `MAX_PARTY` (`reservations/party.ts`), and slots run in clock order from the place's opening, with no slots carried over from the night before. Closing a Reserve the guest has not touched asks nothing.

**Apple Pay and Google Pay on the buy screen.** When the phone's wallet is ready and `consumer-express-pay-setup` says yes (Admin › Offers' express wallets switch and the voucher's gates), Stripe's own wallet button sits above the saved card. It pays the one PaymentIntent `consumer-voucher-buy` opens with `express: true` on the place's account for the server's amount (the sheet shows that amount), and the same request id settles it. A closed sheet or a declined wallet card cancels that PaymentIntent (`consumer-voucher-cancel`), so the card path is free at once. Apple Pay also needs the build's merchant id, `EXPO_PUBLIC_APPLE_MERCHANT_ID` (read by `app.config.ts` and `src/lib/env.ts`): without it Apple Pay is never offered and Payment methods reads "Not available yet".

## The generated rules

The shared rules come from `src/generated/`, never from a second hand-written copy:

- One folder, `src/generated/shared/`, laid out like `packages/place-profile/src`, so relative imports between the copied modules still resolve and each rule exists once in the app.
- `money-state.ts` and `money-codes.ts` are written into it straight from their source in `supabase/supabase/functions/_shared/` (the same bytes place-profile's own twins carry).
- The pure modules of `packages/place-profile/src` the app uses are copied beside them (`lib/offers.ts` stays `lib/offers.ts`).

`scripts/sync-shared.ts` (`deno task sync-shared`) writes them. It copies each listed module and every module it imports by relative path inside `packages/place-profile/src`, and refuses a module that reaches a package import (React, Next, `clsx`) or a browser global. A refusal names the module, the import, the file and line, and the fix, and exits 1. The copies are type-checked by the app's own `tsc`, which has no browser types. `ef-caller-acl.test.ts` scans comments, so `src/generated/` is left out of its scan: a copied comment that names another actor's function must not fail the build.

`.github/workflows/shared.yml` runs the required check "shared modules in sync" (`deno task sync-shared:check`) when either side changes. A module joins the list when a feature first needs it. A rule changes in its source, and both clients get it.
