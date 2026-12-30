# Credits

Credits are Mesita's money: prepaid credit a guest holds at one restaurant and spends there, at the table. A guest gets credit by buying a voucher ([Vouchers](../vouchers/README.md)), by winning a bid ([Bids](../bids/README.md)) or by taking a friend's gift ([Gifts](../gifts/README.md)), and spends it on a bill the waiter opens ([Pay bill](../pay-bill/README.md)). The guest's money goes straight to the place's own Stripe account; Mesita never holds it. What Mesita keeps is the record: an append-only ledger of every credit and debit, per guest, per Merchant account of a place.

The one idea to hold: **a guest's credit at a place is that place's debt to the guest,** held in the place's open [Merchant account](../credit-lines/commerce-accounts.md). So a place may sell credit only after it has promised to honour it and Mesita has agreed how much it may owe. That gives the order every place follows before it sells: accept the terms of the Merchant account, then, in either order, connect [Stripe](../stripe-connect/README.md) and request a [balance limit](../credit-lines/README.md), which Mesita approves. What guests hold there counts against the limit; when the limit is used up, sales pause. Credit never expires, is never cash and is not refundable at checkout.

The key words: **face value** (price plus bonus), **outstanding** (what counts against the limit), **limit**, **available** on the place's side; **Available**, **Pending**, **held** and **spendable** on the guest's. Mesita's fee is 5% on vouchers and accepted bids, taken at the charge; Mesita pays Stripe's card fee ([The order and the fee](the-order-and-the-fee.md)). What a place switches on is [Offers](../offers/README.md); the prices are [Pricing](../pricing/README.md); statuses are [Tickets](../tickets/README.md); disputes, refunds and closing a place are [Disputes and refunds](../disputes-and-refunds/README.md) and [Closure](../closure/README.md).

## Topics

- [Words and balances](words-and-balances.md)
- [The order and the fee](the-order-and-the-fee.md)
- [The ledger](the-ledger.md)
- [The fee breakdown](fee-breakdown.md)
- [For the lawyer](for-the-lawyer.md)
- [For the lawyer: termination](for-the-lawyer-termination.md)
- [Draft contract: Mexico](draft-contract-mexico.md)
- [Draft contract: United States](draft-contract-united-states.md)
- [Draft contract: Canada](draft-contract-canada.md)
- [Draft guest terms: Spanish](draft-guest-terms-spanish.md)
- [Draft guest terms: English](draft-guest-terms-english.md)
- [Not built, and gone](not-built-and-gone.md)

## Hidden by Capabilities

Admin › Capabilities › Payments off hides buying and spending credits ([Capabilities](../admins/capabilities.md), MESITA-7700): no Pay tab, and no Wallet tab in Mesita, no Buy, Bid or Gift Credits, no percent pill or bonus button on a card or a place. `consumer-voucher-buy`, `consumer-bid-send` and `consumer-gift-send` answer 404 `not_available`. A guest who holds credits sees one line on Me with what they hold, which opens nothing; the balance stays stored, untouched, and can be spent again when the switch is back on. Everything else keeps running: no balance, debt, payout, webhook or scheduled job reads the switch.
