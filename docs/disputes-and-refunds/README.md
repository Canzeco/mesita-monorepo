# Disputes and refunds

Credits on Mesita are not refundable: guests and places have no refund button. Money goes back to a card only when Mesita staff send it back by hand, in a few named cases, or when the card network takes it back through a dispute. Because every guest payment is a direct charge on the place's own Stripe account ([Stripe Connect](../stripe-connect/README.md)), every refund and every lost dispute comes off the place's Stripe balance, never Mesita's.

The ledger follows the money. A refund or a lost dispute takes back the purchase's bonus and whatever paid credit the guest still has from it; credit already spent cannot be taken back and is booked as uncovered, which puts the purchase on Admin's Money issues list for a person to look at. Credit sitting in an open gift link is booked uncovered too, and is taken back from the link when the guest takes it back. While a dispute is open, the guest's credit at that place is held so it cannot be spent. Stripe tells Mesita about refunds and disputes through the Connect webhook, `webhook-stripe-event`; the same ledger functions run whether staff refunded in Admin, the owner refunded in their Stripe dashboard, or a bank decided a dispute.

Key words: **uncovered** (credit a refund could not take back), **needs_review** (a purchase a person must look at), **dispute hold** (credit frozen while a dispute is open), **finding** (a problem the nightly money check or a fee read recorded).

## Topics

- [Refunds](refunds.md)
- [Disputes](disputes.md)
- [Money issues and the nightly check](money-issues.md)
