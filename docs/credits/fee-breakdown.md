# The fee breakdown

What the place sees of the money model: one card in Business › Payments that shows, for every payment a Mesita guest made there, what the guest paid, what Stripe took, what Mesita took and what the place kept. On the web it is the **Analytics** section of the management view (`payments/Analytics.tsx` in `apps/web-business`, MESITA-6713); the phone's Business side still draws the older card below (`features/business/payments/ledger-box.tsx`). Its words are in the `ledger` and `offers` catalogs. The rest of the Payments page is [Business app › Payments](../business-app/payments.md).

## What the web shows (Analytics)

- **Day · Week · Month**, in the place's own clock; Week opens first.
- **One table**: Bill, Voucher - Small, Voucher - Big (Voucher - Medium only in a period when one was sold, since it is off sale) and Bid (with the `bids` flag, or once a bid was paid), then Total, with the columns Payments · Guests paid · Stripe fee · Mesita fee · You get. The voucher rows are the server's sums by size (`vouchers` in each period); an older server without them gets one Vouchers row. Numbers only: no headline, no explainers, no list of single payments.
- **A note** under the table counting the payments whose Stripe fee Stripe has not reported yet.

## What the phone shows

- **Day · Week · Month**, in the place's own clock (from midnight, from Monday, from the 1st). Week opens first.
- **The headline**: a green "MX$0" box and "Mesita fee on N of M payments this week.", where N counts the payments that carried no Mesita fee; then "You got MX$X of MX$Y".
- **The period table**: Bills, Vouchers and Bids, then Total, with the columns Payments · Sales · Stripe fee · Mesita fee · You get. On a bill or voucher row the Mesita fee is a green "MX$0 · Free" box; on Bids it is the amount with "10%". The total is the three rows added up.
- **Three explainer lines** (a disclosure on the phone): bills and vouchers are free, because they are the place's own guests paying it; 10% only on bids the place accepts, because a bid brings a guest who was not coming; Stripe's fee is Stripe's (3.6% + MX$3 per card payment, plus IVA, on the place's account; Premier changes no fee).
- **Every payment**: one row per payment, newest first, filtered All · Bills · Vouchers · Bids, with When · Payment ("Bill", "Voucher MX$2,000", "Bid accepted", plus "Refunded" when a refund came) · Guest paid · Stripe fee · Mesita fee · You get. On the phone each row is two lines. The footer counts the rows shown and the fees Stripe has not reported yet.

A failed read hides only this card; the rest of the page still works.

## Where each number comes from

`business-payments-get` answers `ledger`, built by `_shared/business/payments-ledger.ts`. The screens add nothing up, and no number is worked out from a rate.

- **Guest paid** is the row's price less anything refunded. For a bill paid by card it is the card part plus the tip, which ride on one charge.
- **Stripe fee** is the number Stripe reported on the charge's balance transaction on the place's account, stored on the row (`stripe_fee_cents` on `wallet_purchases`, or on `wallet_payments` for a bill) by one writer, `recordStripeFee` (`_shared/wallet/stripe-fee.ts`). The Connect webhook stores it at settle; a read that finds a paid charge without one asks Stripe for up to five of them in the background. Until Stripe reports, the row's Stripe fee and You get read "—" and are counted apart.
- **Mesita fee** is a bid's stored 10% less what a refund returned. On a voucher or a bill it is a fee only if the charge actually carried one (`feeAtCharge` in `fee.ts`), so 0 today.
- **You get** is guest paid minus Stripe fee minus Mesita fee.

The model behind these numbers is [The order and the fee](the-order-and-the-fee.md).
