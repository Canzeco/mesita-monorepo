# Voucher

A guest pays a place ahead and gets more credit than they paid. The paid part is spendable at once; the bonus lands 3 hours later.

**Diagram:** [voucher.mmd](voucher.mmd). Credit bought ahead: the card payment, the bonus that lands 3 hours later, and refunds and disputes.

## Where the credit goes next

**Diagram:** [voucher-credit.mmd](voucher-credit.mmd). Credit at one place is spent on a visit, or given to a friend by a gift link.

- The money lands on the place's own Stripe account. The credit is the place's debt to its guests, so a sale needs room on its credit line.
- When the place's Commerce account ends, open gift links go back to their senders and the credit locks: it is spent and given no more, and the place owes it ([Commerce account](commerce-account.md)).
- Credit never expires and works only at that place. Mesita makes no refunds: Refunded means the place refunded the charge in its own Stripe account, or lost a dispute.
- Stored in `wallet_purchases.status`: `opening`, `open`, `paid`, `failed`, `expired`, `refunded`, `partly_refunded`, `needs_review`. The ticket's status is read from it, the bonus's time and any dispute.

Docs: [The voucher ticket](../docs/vouchers/ticket.md) · [Gifts](../docs/gifts/README.md) · [Disputes and refunds](../docs/disputes-and-refunds/README.md)
