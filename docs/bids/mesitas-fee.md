# Mesita's 10% fee on bids

A bid is the one sale where Mesita brought the guest, so it is the one sale that carries a Mesita fee: 10% of what the guest paid, never of the bonus. Mesita takes nothing at the charge. The place keeps the whole price on its own Stripe account (less Stripe's card fee, which the place pays) and owes Mesita the 10%, which Mesita collects once a month by charging a card the place keeps with Mesita. An unpaid fee pauses that place's bids until it pays. The same monthly charge also collects 5% on vouchers and card bills; the fee model for every sale is [Pricing › Mesita's fee](../pricing/mesitas-fee.md).

The monthly charge sits behind the `bid_fee_charge` flag, off until Pato turns it on, because it charges real cards. Off, the cron states and charges nothing, the card doors answer 404 `not_available`, and Business › Payments shows no Mesita fee row. The fee is still written on every bid row, so nothing is lost while the flag is off.

## What a bid row owes

At Accept, `wallet_bid_accept_open` writes `application_fee_cents` = floor(price × 10%) on the purchase row, and the row keeps `fee_collected = invoice`: owed, not taken. Example: MX$1,000 accepted gives the place MX$1,000 at the charge; it owes Mesita MX$100, so it nets MX$900 before Stripe's fee (`bidPlaceCents`). A row owes its fee less the share refunded (`place_bid_fee_owed`): only a `paid` or `partly_refunded` row owes, so a full refund (`refunded`), a `needs_review` row and a lost dispute owe nothing, and a partly refunded bid owes the fee on what the place kept (MX$500 half refunded owes MX$25). pgTAP checks the sums (`bid_fee.test.sql`); `bid-fee.test.ts` pins the function. A statement keeps the fee each row owed when it was cut (`place_bid_fee_lines.fee_cents`): a refund that lands after the cut does not lower a charge already stated.

## The monthly statement

`cron-bid-fee-charge` runs daily at 15:00 UTC, 09:00 in Mexico City (pg_cron job `charge-bid-fees`). For each place with bid rows not yet stated, or with an unpaid charge:

1. **The statement.** `place_bid_fee_statement_open` cuts one charge (`place_bid_fee_charges`) from every bid row (and every voucher and card bill row, [The monthly fee charge](../pricing/bid-fee-charge.md)) paid before 00:00 on the 1st of the current month in Mexico City (`cutBefore`) that no charge has stated yet. `place_bid_fee_lines` ties each row to at most one charge, so a row is never charged twice. Under MX$10, Stripe's minimum (`BID_FEE_MIN_CENTS`; 50 hundredths in another currency), nothing is cut and the rows wait for next month. A place has at most one unpaid charge per mode. In practice the cut happens on the 1st and the other days retry.
2. **The charge.** One off-session PaymentIntent on Mesita's own Stripe account, against the card in `place_fee_cards`:
   - created **unconfirmed** under the key `bid-fee:<charge id>:<attempt>`, **named** on the row (`stripe_payment_intent_id`, a guarded write), and only then **confirmed** under `bid-fee-confirm:<charge id>:<attempt>`. A PaymentIntent the row does not name is never confirmed by anyone;
   - a row that already names a PaymentIntent is read back (and confirmed under the same key if it never was), never charged again;
   - **search before a new attempt:** a `pending` row with attempts but no PaymentIntent first asks Stripe by `metadata['bid_fee_charge_id']` whether that attempt made one; if not, it runs the same attempt again under the same key, never a new one;
   - a new attempt (a new charge, after a decline, after no card) is taken by a guarded write on `status`, `attempts` and `stripe_payment_intent_id`: of two runs reading the same row, one moves it and the other charges nothing.
3. **The outcome.** Succeeded is `paid`. A decline is `failed`. No card is `no_card`. Stripe down, a lost answer, processing or a killed run leaves it `pending`, read again next run. A run with errors answers 500, so the cron log shows it.

## The pause and the card

While a place has a `failed` or `no_card` charge, `wallet_bid_open` refuses it (`place_unavailable`) and the place screen hides Bid Credits (`placeTakesBids`). Bids already accepted are untouched; bills and vouchers never pause.

The owner adds or changes the card in Business › Payments (web and phone): `business-fee-card-setup` opens a Stripe Checkout in setup mode on the place's own customer on Mesita's account (`ensureFeeCustomer`, `startCardSetup`). Coming back from the card page, saved or cancelled, calls `business-fee-card-sync`, which stores the newest card (`saveNewestCard`) and **retries** a `failed` or `no_card` charge at once (`retryAfterCard`), so a paused place takes bids as soon as it pays. A `pending` charge is the cron's and is never touched there. Both doors are owner only.

The Payments row ("Mesita fee": what is owed or why bids are paused, the card, the last payment, a pill Bids paused · Card on file · No card) is described in [Pricing › Mesita's fee](../pricing/mesitas-fee.md).

**Kill switch:** `select cron.unschedule('charge-bid-fees');`, or the flag.

Code: `_shared/wallet/bid-fee.ts` (`runBidFeeCharges`, `chargeStatement`, `retryAfterCard`, `bidFeePaused`), `cron-bid-fee-charge`, `business-fee-card-setup`, `business-fee-card-sync`, migration `20270130150000_bid_fee_monthly_charge.sql`. Tests: `bid-fee.test.ts`, `tests/database/bid_fee.test.sql`.
