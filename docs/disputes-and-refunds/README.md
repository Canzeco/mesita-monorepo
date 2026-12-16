# Disputes and refunds

**Mesita makes no refunds.** Credits are not refundable: no guest, no place and no staff member has a refund button in any Mesita app, and no Edge Function sends a guest's money back. Money returns to a guest's card in two ways, both outside Mesita: the place refunds a charge in its own Stripe dashboard, or the guest's bank takes the payment back through a dispute. Because every guest payment is a direct charge on the place's own Stripe account ([Stripe Connect](../stripe-connect/README.md)), both come off the place's Stripe balance, never Mesita's.

The ledger follows the money. Such a refund or a lost dispute takes back the purchase's bonus and whatever paid credit the guest still has from it; credit already spent cannot be taken back and is booked as uncovered, which puts the purchase on Admin's Money issues list for a person to look at. Credit sitting in an open gift link is booked uncovered too, and is taken back from the link when the guest takes it back. While a dispute is open, the guest's credit at that place is held so it cannot be spent. Stripe tells Mesita about both through the Connect webhook, `webhook-stripe-event`.

What a place pays Mesita itself (adding a place, Premier) has its own rule: no refunds either, except the automatic return of a payment for something Mesita could not deliver ([The paid add](../creation/paid-add.md), [Premier](../premier/README.md)). The payment of an [ended account's debt](../credit-lines/pay-the-debt.md) is returned only when it does not settle that debt, by staff, in Stripe's dashboard.

One ticket carries the word and is not one of these: the [Refund](../tickets/refund.md) a guest gets when a place's Commerce account ends with their credit in it. The place pays Mesita a debt its contract sets, and Mesita passes it on to the guest's bank account. No sale is undone.

Key words: **uncovered** (credit a refund could not take back), **needs_review** (a purchase a person must look at), **dispute hold** (credit frozen while a dispute is open), **finding** (a problem the nightly money check or a fee read recorded).

## Topics

- [When Stripe reports a refund](refunds.md)
- [Disputes](disputes.md)
- [Money issues and the nightly check](money-issues.md)
- [Paying people in their bank](paying-people.md)
