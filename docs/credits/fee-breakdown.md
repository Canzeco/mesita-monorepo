# The fee breakdown

The fee breakdown is what the money model looks like payment by payment: for every payment a Mesita guest made at a place, what the guest paid, what Stripe took, what Mesita took and what the place kept, summed by Day, Week and Month in the place's own clock (from midnight, from Monday, from the 1st). The server computes it on every Commerce read; today no screen draws it.

Business › Commerce carries no Analytics (Pato: "avoid redundancies, no Analytics on the Payments page"), on the web or the phone. Its numbers belong under the Activity menu row, and a page there that reads `ledger` is a new issue; Commerce ends with a banner that links to Activity and Payouts. Its words stay in the `ledger` and `offers` catalogs. While `money_config.collect_fee` is off, the `ledger` catalog says bills and vouchers carry no Mesita fee *today* ("Today…" / "Hoy…"), never for good and never with the 5%; the PR that turns the switch on rewrites those keys ([Mesita's fee › When the switch turns on](../pricing/mesitas-fee.md#when-the-switch-turns-on)). The rest of the Commerce page is [Business app › Commerce](../business-app/payments.md).

## What the read holds

- **Periods:** Day, Week and Month, each in the place's clock.
- **Rows:** Bill, each voucher size sold in the period, and Bid, then Total, with Payments · Guests paid · Stripe fee · Mesita fee · You get. An older server without voucher sizes sends one Vouchers row.
- **Every payment:** one row per payment, newest first, with When, the payment, Guest paid, Stripe fee, Mesita fee and You get, and a count of the payments whose Stripe fee Stripe has not reported yet.

## Where each number comes from

`business-payments-get` answers `ledger`, built by `_shared/business/payments-ledger.ts`. The screens add nothing up, and no number is worked out from a rate.

- **Guest paid** is the row's price less anything refunded. For a bill paid by card it is the card part plus the tip, which ride on one charge.
- **Stripe fee** is the number Stripe reported on the charge's balance transaction on the place's account, stored on the row (`stripe_fee_cents` on `wallet_purchases`, or on `wallet_payments` for a bill) by one writer, `recordStripeFee` (`_shared/wallet/stripe-fee.ts`). The Connect webhook stores it at settle; a read that finds a paid charge without one asks Stripe for up to five of them in the background. Until Stripe reports, the row's Stripe fee and You get read "—" and are counted apart.
- **Mesita fee** is what the charge carried to Mesita, less what a refund returned: 5% of a voucher's or a bid's price, 5% of a card bill's card part. A bid accepted before 2026-12-22 stored 10% and still shows it. A charge that carried none (`money_config.collect_fee` off) shows 0: nothing bills a fee later (`feeAtCharge`).
- **You get** is guest paid minus Stripe fee minus Mesita fee.

The model behind these numbers is [The order and the fee](the-order-and-the-fee.md).
