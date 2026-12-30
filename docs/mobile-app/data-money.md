# Data: money

How the phone handles amounts. The rule is simple: what a guest is charged, receives or holds is always the server's number; the app shows it and never works it out. Shared rules (offer labels, a basket's preview line, opening hours, reservation slots) are copied from their one source and used for display only. The money systems themselves are [Credits](../credits/README.md), [Vouchers](../vouchers/README.md), [Pay bill](../pay-bill/README.md) and [Bids](../bids/README.md); the rest of the data layer is [Data](data.md).

## Amounts

Amounts are integer cents end to end. They are printed by the shared `moneyLabel` (`shared/src/generated/shared/lib/money.ts`): the currency first, no cents on a whole amount, both on one with cents ("MX$1,150", "MX$170.50", "US$29"). No feature formats money itself. Amounts in different currencies are never added together; a total is one line per currency.

## One wallet read

`consumer-wallet-get` is read under one key, `["wallet"]`, with one schema (`walletQuery` and `readWallet` in `features/wallet/api.ts`). A place's Credits, Send Gift and its picker, Pay's credit rows, Tickets › Vouchers, Refunds and Gifts, the credit, refund and gift tickets and Delete account each derive their view from it with `select`; any money change invalidates that one key. Each ledger line carries its `id`, and a credit ticket is found by it. Tickets › Bills pages through every visit with Load more.

## One default card

The server stores only "pay by card". Which saved card is the default is this phone's last pick (`features/pay/last-card.ts`), else the card in use, else the first unexpired one (`cardExpired` in `lib/card.ts`). Payment methods lights that card, and Buy and the Prepay offer on an open bill charge it. A pick is remembered only once the server takes the method, and it re-reads the Buy and Prepay cards.

**The server side.** `consumer-card-add` creates a Stripe SetupIntent on the guest's own Stripe customer and answers its client secret, so the app saves the card in Stripe's sheet and nothing is charged; a fourth card is refused (409 `too_many`). `consumer-card-remove` detaches one of the caller's own cards and answers ok when it is already gone. `consumer-pay-method-set` stores the one way to pay: `card`, `apple_pay` or `google_pay`. Cards live in the Stripe mode of `PAYMENTS_STRIPE_MODE`, the one a bill reads.

## Paying a bill

- **Prepay in the bill box.** A Prepay that gets no answer, a 5xx, an unreadable answer or `in_progress` is sent again under the same request id, up to 3 times (`buyUntilAnswered` in `features/pay/bill-offer.ts`). It never reads "card declined". Only a refusal that closes the purchase starts a new request id. When the card says "succeeded", the box reads the purchase and ends only on paid, failed or expired; `endPrepay` ends a Prepay once, so the poll and that read cannot both end it. The box stays on screen while a Prepay is processing.
- **The paid bill** replaces the QR screen with its receipt (`/tickets/visit?id=<attemptId>`, footer "See receipt") and refreshes the wallet and tickets.
- **The QR** re-mints a minute before the code expires by the server's clock, never sooner than 15 s after the last mint; the timer reads the clock skew without re-arming on it.
- **The open bill** is read again every 10 s while Pay or Wallet is in front (`useOpenBillPlace`): See your bill on Pay, Bill to pay on that place's card.
- A failed saved-card read on Buy shows an error with Try again, never "add a card". A gift claim keeps Take the credit under any failure but the four final refusals.

## Apple Pay and Google Pay

On the buy screen, when the phone's wallet is ready and `consumer-express-pay-setup` says yes (Admin's express-wallets switch and the voucher's own gates), Stripe's wallet button sits above the saved card. It pays the one PaymentIntent `consumer-voucher-buy` opens with `express: true` on the place's Stripe account, for the server's amount, and the same request id settles it. A closed sheet or a declined wallet card cancels that PaymentIntent (`consumer-voucher-cancel`), so the card path is free at once. Apple Pay also needs the build's merchant id, `EXPO_PUBLIC_APPLE_MERCHANT_ID` (read by `shared/app-config.js` and `shared/src/lib/env.ts`); without it Apple Pay is never offered and Payment methods reads "Not available yet".

## Reservation times

Every reservation time reads in the place's time zone (`whenLine` through the shared `placeTz`, Mexico City when the place has none), never the phone's. Reserve and Reschedule share one `MAX_PARTY` (`features/reservations/party.ts`). Slots run in clock order from the place's opening, with none carried over from the night before. Closing a Reserve the guest has not touched asks nothing.

## The generated rules

Shared rules come from `shared/src/generated/`, never from a second hand-written copy:

- `shared/src/generated/shared/` is laid out like `packages/place-profile/src`, so relative imports between copied modules still resolve.
- `money-state.ts` and `money-codes.ts` are copied straight from `supabase/supabase/functions/_shared/`, the same bytes the web's copies carry.
- The pure modules of `packages/place-profile/src` the app uses are copied beside them (`lib/offers.ts` stays `lib/offers.ts`).

`scripts/sync-shared.ts` (`deno task sync-shared`) writes them. It copies each listed module and every module it imports by relative path, and refuses a module that reaches a package import (React, Next, `clsx`) or a browser global, naming the module, the import, the line and the fix. The app's own `tsc`, which has no browser types, type-checks the copies. `shared/src/generated/` is left out of the caller scan, because a copied comment may name another app's function.

The required check "shared modules in sync" (`deno task sync-shared:check` in `.github/workflows/shared.yml`) fails a PR whose copy drifted. A module joins the list when a feature first needs it. A rule changes at its source, and both clients get it.
