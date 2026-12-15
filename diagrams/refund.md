# Refund

When a place closes for good, its guests may still hold credit there. One **refund ticket** per place settles it: the place pays Mesita, then Mesita pays each guest, all by bank transfer, by hand.

```mermaid
stateDiagram-v2
  state "Waiting for the place" as open
  state "Refunding" as funded
  state "Completed" as completed
  state "Cancelled" as cancelled
  [*] --> open: staff open it on a closed place
  open --> funded: the place's transfer reached Mesita
  funded --> funded: one guest is paid
  funded --> completed: the last guest is paid
  open --> cancelled: staff cancel, the credit goes back
  completed --> [*]
  cancelled --> [*]
```

Stored in `place_refunds.status` as `open`, `funded`, `completed`, `cancelled`.

## The money

```mermaid
sequenceDiagram
  participant G as Guest
  participant P as Place
  participant M as Mesita
  G->>P: pays MX$100 for a voucher
  P->>G: owes MX$120 in credit
  Note over P: closes for good, nothing spent
  M->>M: opens the ticket, the credit leaves the guest's balance
  P->>M: transfers MX$120
  M->>G: transfers MX$120
```

- The place owes the **face value of the unspent credit, bonus included**, not what it received.
- The money goes to **whoever holds the credit now**. If A bought it and gave it to C, C is paid. That is why it is not a Stripe refund, which can only go back to A's card.
- A gift link nobody took goes back to its sender first.
- No guest is paid before the place pays. If the place never pays, the ticket waits: Mesita advances nothing.
- Mesita records each transfer's reference and never stores a bank account number.

A normal purchase refunded while the place is open is a different thing: it goes back to the card through Stripe, and shows on [the voucher](voucher.md).

Docs: [The refund ticket](../docs/closure/refund-ticket.md) · [Card refunds](../docs/disputes-and-refunds/refunds.md)
