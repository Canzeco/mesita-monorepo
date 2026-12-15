# Bid

A guest offers the same cash to 2 to 10 places for an hour. The bonus falls from 50% to 20%, and the first place to accept wins. **Bids are off at launch**: guests see Coming soon on Pay.

```mermaid
stateDiagram-v2
  [*] --> live: Send bid, the card is checked for MX$0
  live --> accepting: a place presses Accept, the bonus is fixed
  accepting --> accepted: the card is charged
  accepting --> failed: the bank refuses the card
  accepting --> live: the place's Stripe refuses, or it takes over 2 minutes
  accepting --> expired: the same, past the hour
  live --> expired: 1 hour passes
  live --> cancelled: the guest takes it back
  accepted --> [*]
  failed --> [*]
  expired --> [*]
  cancelled --> [*]
```

| Stored in `wallet_bids.status` | The guest reads | The other places read |
| --- | --- | --- |
| `live` | Live | Live |
| `accepting` | Live, "A place is accepting your bid" | Taken by another place |
| `accepted` | Paid, bonus pending, then Completed 1 hour later | Taken by another place |
| `failed`, `expired`, `cancelled` | Failed, Expired, Cancelled | The same |

- Nothing is charged until a place accepts. Failed, Expired and Cancelled cost nothing.
- A guest has one live bid at a time.
- A won bid is then like a voucher: it can be Refunded or Disputed, and its credit is spent, given or settled the same way ([Voucher](voucher.md)).

Docs: [The bid lifecycle](../docs/bids/lifecycle.md) · [The bid ticket](../docs/bids/ticket.md)
