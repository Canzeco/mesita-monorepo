# Partner account

A place is the big box: its profile, its reviews, its reservations. Its **Partner account** is a smaller box inside it, the part that sells: the Stripe connection, the signed terms, the balance limit, and the credit guests hold, which the place owes them. A place may have several over the years and only one open at a time. Nothing moves from one to the next.

**Diagram:** [commerce-account.mmd](commerce-account.mmd). From connecting Stripe to selling, what pauses it, and how it ends and another one opens. Terminate, paying the debt and collection are built and off.

| State | What it means | Stored in `commerce_accounts.status` |
| --- | --- | --- |
| Setting up | The place does not accept prepayments yet: Stripe, the signature, the guarantor once the text asks for one, or its first live balance limit is missing | `open` |
| Selling | It sells | `open` |
| Paused | It sold before and cannot now: a Stripe problem, a new owner, a guarantor who has not signed yet, its owner is taking the place out (Closing) or switched its sales off (vouchers and bids), the place is hidden, or Mesita stopped its sales | `open` |
| Payment due | Terminated; the restaurant owes what its guests held | `payment_due` |
| In collection | Terminated; it did not pay and staff gave the case to an agency or a law firm | `in_collection` |
| Payment clearing | Terminated; it paid by card and Stripe has not released the money | `clearing` |
| Settled | Terminated; it owes nothing | `settled` |

- **The signature brings no amount.** The owner requests a balance limit and Mesita approves it; it is live once Stripe is ready too, and it only grows. The only text signed today asks for no guarantor.
- **Built, and off until the contract text is published:** Terminate, by the place's owner or Mesita staff, paying the debt, and collection, all behind the flag `commerce_terminate`. While it is off no account ends, so every account is `open`.
- **What Terminate does, at once:** the place leaves its live bids, open gift links go back to their senders, each guest's credit locks as one refund, and their sum is the debt, fixed. Nothing sells or spends there afterwards.
- **An open advance closes with the account.** Terminate closes every advance of [Special vouchers](../vouchers/special.md) first; the place owes nothing for credit that was not sold.
- **Paying the debt:** by card, on Stripe's page, for the whole debt plus Stripe's fee; Settled only when Stripe says the money is available. Or by a bank transfer a super admin saw arrive: Settled at once.
- **Settled can go back to Payment due,** only when the payment that settled it was refunded or disputed: a card can be disputed after the money was released. A dispute won brings it back.
- **In collection** is a decision of Mesita staff, with the name of the agency or law firm and a note; no number of days does it. The owner and the guarantor can still pay. A payment that goes back leaves the account at Payment due. When the money cannot be recovered staff mark it: the account stays In collection, the debt is still owed, and the guests are told Mesita could not recover it and does not pay it.
- **Each guest's [Refund](refund.md)** is a ticket on their phone. Mesita pays it only while the account is Settled, when staff press Pay in Admin.
- While the debt is unpaid it follows the guests' credit: a card refund or a lost dispute lowers it, and at zero the account is Settled.
- **The guarantor** is built and waits for the approved text: one person who signs the same Partner agreement and answers with the company. Until that text is published no account needs one. Once its owner signs that text, no balance limit is approved and no credit is sold until the guarantor signs. Another account, or a new owner, needs the signature again.
- Setting up, Selling and Paused are worked out from Stripe, the signatures, the balance limit, the place and its switches, and never stored. An account leaves Setting up for good the first time it has an approved balance limit that is live. A balance limit that is full, and Mesita's stop over every place at once, pause no account. One way to sell that works, vouchers, bids or Special vouchers, is enough to read Selling. The admin console shows these states on Objects › Partner Accounts, with the reason beside Paused.
- **An account is not yet a Mesita Partner.** An account exists from the first signature or Stripe connection; the place is a Mesita Partner when it accepts prepayments.
- While it is Setting up the place has no Pay Bill: it is not on the guest's list and no bill opens there ([Visit](visit.md)). Paused keeps it.
- An account that owes nothing when it ends is Settled at once.
- **It ends apart from the place.** Terminate ends the account and leaves the place on Mesita. An owner removes the place only once this account is Settled; while it is open and signed, or owes, the place is Closing ([Place](place.md)).
- **No signal ends it.** Guests' reports and Google's word are shown to staff on Admin › Approvals › Signals; staff may stop its voucher sales, which is Paused, never Terminated ([Signals](../closure/signals.md)).
- A terminated account never opens again. The database refuses it.
- Another account opens only when the last one is Settled, Google says the place is operating, the place is not closed, and a person at Mesita opens it with a note.
- A new owner is not a new account: they confirm Stripe and sign the same one ([Place](place.md)).

Docs: [The guarantor](../credit-lines/the-guarantor.md) · [Partner accounts](../credit-lines/commerce-accounts.md) · [Terminate a Partner account](../credit-lines/terminate-a-commerce-account.md) · [Pay the debt](../credit-lines/pay-the-debt.md) · [In collection](../credit-lines/collection.md) · [Balance limit](../credit-lines/README.md) · [Stripe Connect](../stripe-connect/README.md)
