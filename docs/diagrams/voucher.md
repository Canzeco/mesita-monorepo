# Voucher

A guest pays a place ahead and gets more credit than they paid. The paid part is spendable at once; the bonus lands 3 hours later.

**Diagram:** [voucher.mmd](voucher.mmd). Credit bought ahead: the card payment, the bonus that lands 3 hours later, and refunds and disputes.

## Where the credit goes next

**Diagram:** [voucher-credit.mmd](voucher-credit.mmd). Credit at one place is spent on a visit, or given to a friend by a gift link.

- Bought with no account ([Quick Checkout](../vouchers/quick-checkout.md), built and off), the credit has no owner until someone takes it through its link. The bonus still counts from the payment.
- The money lands on the place's own Stripe account. The credit is the place's debt to its guests, so a sale needs room under its balance limit.
- When the place's Merchant account ends, open gift links go back to their senders and the credit locks: it is spent and given no more, and the place owes it ([Merchant account](commerce-account.md)).
- Credit never expires and works only at that place. Mesita makes no refunds: Refunded means the place refunded the charge in its own Stripe account, or lost a dispute.
- Stored in `wallet_purchases.status`: `opening`, `open`, `paid`, `failed`, `expired`, `refunded`, `partly_refunded`, `needs_review`. The ticket's status is read from it, the bonus's time and any dispute.

Docs: [The voucher ticket](../vouchers/ticket.md) · [Gifts](../gifts/README.md) · [Disputes and refunds](../disputes-and-refunds/README.md)
