# Refund

When a place closes for good, its guests may still hold credit there. One **refund ticket** per place settles it: the place pays Mesita, then Mesita pays each guest, all by bank transfer, by hand.

**Diagram:** [refund.mmd](refund.mmd). One ticket per closed place: the place pays Mesita what its guests' credit is worth, then Mesita pays each guest, by hand.

Stored in `place_refunds.status` as `open`, `funded`, `completed`, `cancelled`.

## The money

**Diagram:** [refund-money.mmd](refund-money.mmd). An example: the place received MX$100 and issued MX$120 in credit nobody spent, so MX$120 goes from the place to Mesita to the guest.

- The place owes the **face value of the unspent credit, bonus included**, not what it received.
- The money goes to **whoever holds the credit now**. If A bought it and gave it to C, C is paid. That is why it is not a Stripe refund, which can only go back to A's card.
- A gift link nobody took goes back to its sender first.
- No guest is paid before the place pays. If the place never pays, the ticket waits: Mesita advances nothing.
- Mesita records each transfer's reference and never stores a bank account number.

A normal purchase refunded while the place is open is a different thing: it goes back to the card through Stripe, and shows on [the voucher](voucher.md).

Docs: [The refund ticket](../docs/closure/refund-ticket.md) · [Card refunds](../docs/disputes-and-refunds/refunds.md)
