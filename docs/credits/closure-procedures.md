# 9b. Closure: negative balances and the staff procedures

Three things Closure (§9) leaves to people: who carries a place's Stripe balance when closure refunds take it below zero, how credit one guest sent another at a closed place goes back, and the daily look at places Google disabled. Everything here is by hand (Pato, 2026-12-08: do not automate).

## 1. A negative Stripe balance after closure refunds

- **Where the money comes from.** A voucher is a direct charge on the place's own Stripe account (§1), so every closure refund comes off that account's balance, never Mesita's. A place that has already paid out what it sold, or closed with little coming in, can be taken below zero by the refunds.
- **The account Mesita creates.** `business-payment-onboarding-start` (`_shared/business/connect-onboarding.ts`) creates every place's account with controller properties, not a `type`: `CONNECT_CONTROLLER` in `_shared/business/payments.ts` is `stripe_dashboard.type = express`, `fees.payer = account` (`controllerFees(false)`, `_shared/wallet/fee.ts`), `losses.payments = stripe`, `requirement_collection = stripe`, sent with `Stripe-Version: 2026-06-24.preview`. If Stripe refuses that pair, the fallback `CONNECT_CONTROLLER_NO_DASHBOARD` changes only the dashboard to `none`; `losses.payments` stays `stripe` on both paths. So in Stripe's words the account is neither Standard, Express nor Custom: Standard's money posture (losses and fees on Stripe's side and the place's) with an Express dashboard. The partners' accounts (`_shared/partners/connect.ts`) are different, `losses.payments = application`, and are not part of this.
- **Stripe's rule for that account.** Stripe allocates a refund to the account the charge was made on, nets negative transactions against the account's future payments when it can, and decides who covers a balance still negative by `controller.losses.payments`: `stripe` means "Stripe is liable when this account can't pay back negative balances resulting from payments"; `application` would make Mesita's platform liable, held through a `connect_reserved` reserve on the platform balance and, after 180 days negative, a `connect_collection_transfer` out of it. Sources: [Migrate to controller properties](https://docs.stripe.com/connect/migrate-to-controller-properties) (the `controller.losses.payments` row) and [Connect account balances](https://docs.stripe.com/connect/account-balances) ("Accounting for negative balances", "Understand connected reserve balances").
- **What that means for a closing place.** With `losses.payments = stripe`, the place owes the shortfall to Stripe: Stripe takes it from the place's next payments and, where the bank supports it, debits the place's bank account. Mesita's platform balance is not reserved or debited for it. Stripe's automatic bank debit lists Australia, Canada, SEPA countries including the UK, New Zealand and the US; Mexico is not on it, so for a Mexican place Stripe recovers only from future payments, and if none come, the loss is Stripe's. Mesita still owes the guests what the closure refund promises, and still asks the owner for the statement's total (§9, step 7).
- **Not confirmed on Stripe.** No account stores its controller (`place_payment_accounts` keeps charges, payouts and requirements only), and no agent has a Stripe read tool, so this reading is from the code and Stripe's docs. To confirm, read one place account in each mode (`GET /v1/accounts/{id}`, `controller.losses.payments`) in the Stripe Dashboard or the API; agents never write to live Stripe.
- **Open question for Pato.** Stripe's rule says who carries a balance the place cannot repay. It does not say what Mesita does when a closure refund cannot go through because the place's balance is short. The choice:
  - **A. Leave it to Stripe (today's posture).** Refund each guest; if the balance goes negative, Stripe recovers it from the place or carries the loss. Mesita pays nothing and asks the owner for the statement. Risk: a pattern of negative accounts on Mesita's platform can bring Stripe's risk review to Mesita.
  - **B. Mesita covers the shortfall.** Before refunding, staff check the place's available balance; where it is short, Mesita sends the difference to the place's account (a transfer from the platform) and bills the owner for it. Guests are always paid; Mesita carries the risk of not collecting.
  - Until Pato decides, staff follow A, and a refund Stripe refuses for funds is recorded on the statement's note and on the issue, not paid from Mesita's balance.

## 2. Credit sent to another guest at a closed place

The closure Refund (§9) pays back a guest's own purchases only. Credit a guest received from another guest (§11) is not a purchase of theirs: it stays on the statement. The rule (MESITA-6408, from the 2026-12-08 handoff): **the refund goes to the person who paid**, the sender, never the recipient.

- **Open link (not yet taken).** The statement counts it on the sender's row (`open_gift_cents`). Staff ask the sender to take the link back (`consumer-gift-take-back`, from their Wallet); the credit returns to their balance at the place, and Refund on their row then covers it like the rest of their credit. If they cannot, staff leave it on the statement and record it.
- **Taken link (credit with the recipient).** Staff work it one gift at a time:
  1. **Find the gifts.** On the statement, a recipient row whose Refund answered less than its balance holds credit from someone else. `wallet_gifts` (status `claimed`, the place, the recipient) names each sender and amount; staff ask for that read on the issue, never run it by hand.
  2. **Work out the amount.** The sender paid the price, not the bonus: the refund is the gift's amount at the price share of the sender's newest purchase at the place before the gift (gift × price ÷ (price + bonus)), rounded down to the centavo, never more than that purchase's price not yet refunded. A gift of MX$230 from a MX$1,000 + MX$150 voucher refunds MX$200.
  3. **Refund the sender.** In the Stripe Dashboard, on the place's connected account, a partial refund of that purchase's charge for the amount. The Connect receiver (`charge.refunded`) records it on the purchase; the credit it cannot take back from the sender's balance (it is with the recipient) is recorded as uncovered and the purchase lands on Configurations › Offers › Money issues as under review.
  4. **Close the finding.** Mark resolved on Money issues, the note naming the gift, the recipient and this procedure.
  5. **Tell both guests.** The sender: the amount is going back to their card. The recipient: the place closed and the credit they were sent went back to the person who paid for it.
  6. **Record it** with the closure record (§9, step 8): gift, sender, recipient, amount refunded.
- **What stays.** The recipient's credit stays on the ledger, on the statement, at a place that sells nothing and opens no bills; it is not cancelled by hand.

## 3. The daily check of places Google disabled

A place is disabled automatically when Google reports it closed (`CLOSED_TEMPORARILY` or `CLOSED_PERMANENTLY`): the trigger `pulsing_off_disables_the_place` sets `places.status` from `active` to `paused` on the change (Docs › Atlas › Place states). Google is sometimes wrong, and a disabled place sells no vouchers, opens no bills and its guests cannot spend there (§9, "Disabled is not closed"). Re-enabling is always the operator's: Google saying OPERATIONAL again never re-enables.

Once a day, a staff member:

1. **Lists them.** Admin › Manage › Multiple Places (`/manage-multiple`) › Mesita Search › **All places**, then State **Disabled** and the pill **yes**. The table shows every place switched off, with its Profile States.
2. **Picks Google's.** A row with **Pulsing** no and **Deleted** no was most likely disabled by Google; Pulsing yes with Disabled yes was switched off by hand, and is left alone. Nothing stores which writer disabled a place, so this is the reading.
3. **Checks each new one.** Open the place on Google Maps (its name on Single Place) and call or message the owner.
   - **Still open (a false positive):** select it and press **Enable** on Mesita Edit (`admin-place-listed-set`), or Enable on the place's Admin tab. It stays enabled until Google's status changes again.
   - **Closed for a while:** leave it disabled; its guests' credit stays valid.
   - **Closed for good:** follow the Closure checklist (§9) from step 3.
4. **Notes it** on the place's issue, or a new one in the Wallet project when it has credit outstanding (its Statement on Credit lines › All places shows the amount).

A list of its own in Admin is not built; this filter is the list until Pato asks for one.
