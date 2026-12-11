# The monthly bid fee charge

Mesita's 10% on accepted bids is not taken at the charge. Once a month Mesita charges each place's card, on Mesita's own Stripe account, for the fees its bids owe. A place that cannot be charged has its bids paused until it pays; vouchers and bills never pause. All of it is behind the `bid_fee_charge` feature flag, which only Pato turns on because it charges real cards. With the flag off the cron charges nothing, the card doors answer 404 `not_available`, and Business › Payments shows no Mesita fee row.

The code is `_shared/wallet/bid-fee.ts`, the cron `cron-bid-fee-charge`, and the card doors `business-fee-card-setup` and `business-fee-card-sync`.

## The card

A place keeps one card with Mesita. The owner adds it on Business › Payments, on the Mesita fee row:

- `business-fee-card-setup` opens Stripe Checkout in setup mode; no money moves.
- Coming back, `business-fee-card-sync` stores the newest card on the place's customer. The web console lands on Payments with `?fee_card=saved`; on the phone the browser closes.
- Stored in `place_fee_cards`: one Stripe customer on Mesita's account per place and mode.

## The statement

`cron-bid-fee-charge` runs daily at 09:00 Mexico City time (pg_cron job `charge-bid-fees`). For each place, `place_bid_fee_statement_open` cuts a charge (`place_bid_fee_charges`) from every bid row paid before the 1st of the current month that no charge has stated yet; `place_bid_fee_lines` ties each row to at most one charge.

- A row owes `floor(application_fee_cents × (price − refunded) / price)`: nothing for a full refund or a lost dispute. A refund after the cut does not reopen the charge.
- Under MX$10 (Stripe's minimum, `BID_FEE_MIN_CENTS`) nothing is cut and the rows wait for next month.
- A place has at most one unpaid charge per mode.

## The charge

One off-session PaymentIntent on the card, created **unconfirmed** under the key `bid-fee:<charge id>:<attempt>`, named on the row (`stripe_payment_intent_id`), then confirmed under `bid-fee-confirm:<charge id>:<attempt>`. A PaymentIntent the row does not name is never confirmed.

Outcomes: succeeded is `paid`; a decline is `failed`; no card is `no_card`. Stripe down, a lost answer or a killed run leaves the charge `pending`, tried again the next day and never charged twice:

- A row that names a PaymentIntent is read back, and confirmed under the same key if it never was; processing stays `pending`.
- A `pending` row with `attempts > 0` and no PaymentIntent first searches Stripe by `metadata['bid_fee_charge_id']`. A succeeded one is `paid`; one never confirmed is named and confirmed. With nothing found, it runs attempt N again under key N, never a new key.
- A new attempt (after a decline or no card) is taken by a guarded write on `status`, `attempts` and `stripe_payment_intent_id`: of two runs reading the same row, one moves it to N+1 and the other charges nothing.

## The row on Payments

Business › Payments shows the Mesita fee row under Stripe (web `MesitaFeeRow.tsx`, phone `payments/mesita-fee-row.tsx`): "Mesita fee", a grey line (what is owed, or in red why bids are paused), the card ("Visa •••• 4242") and the last payment, a pill (Bids paused · Card on file · No card), and Add card or Change card for the owner.

## The pause

While a place has a `failed` or `no_card` charge, `wallet_bid_open` refuses it (`place_unavailable`) and the place screen hides Bid Credits (`placeTakesBids`). Coming back from the card page (`business-fee-card-sync`, saved or cancelled) tries a `failed` or `no_card` charge again at once; a `pending` charge belongs to the cron and is never touched there. The cron also retries daily. Once the charge is paid, bids resume. Bids themselves are in [Bids](../bids/README.md).
