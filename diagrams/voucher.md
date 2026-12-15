# Voucher

A guest pays a place ahead and gets more credit than they paid. The paid part is spendable at once; the bonus lands 3 hours later.

```mermaid
stateDiagram-v2
  state "Paid, bonus pending" as B
  [*] --> Processing: the guest pays by card
  Processing --> B: paid, with a bonus
  Processing --> Completed: paid, no bonus
  Processing --> Failed: the card did not go through
  B --> Completed: the bonus lands
  B --> Refunded: refunded to the card
  Completed --> Refunded: refunded to the card
  B --> Disputed: the bank opens a dispute
  Completed --> Disputed: the bank opens a dispute
  Disputed --> Completed: the place wins
  Disputed --> Refunded: the place loses
  Failed --> [*]
  Refunded --> [*]
```

## Where the credit goes next

```mermaid
flowchart LR
  C["Credit at one place"] -->|"Pay Bill"| S["Spent: a visit"]
  C -->|"Send Gift"| L["Gift link: open"]
  L -->|"a friend takes it"| F["The friend's credit"]
  L -->|"the sender takes it back"| C
  F --> S
  C -.->|"the place closes"| R["Refund ticket"]
  F -.->|"the place closes"| R
```

- The money lands on the place's own Stripe account. The credit is the place's debt to its guests, so a sale needs room on its credit line.
- Credit never expires and works only at that place.
- Stored in `wallet_purchases.status`: `opening`, `open`, `paid`, `failed`, `expired`, `refunded`, `partly_refunded`, `needs_review`. The ticket's status is read from it, the bonus's time and any dispute.

Docs: [The voucher ticket](../docs/vouchers/ticket.md) · [Gifts](../docs/gifts/README.md) · [Refund](refund.md)
