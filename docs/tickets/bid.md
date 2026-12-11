# 5. Bid (a guest bids for credits)

A guest bids MX$200, MX$500 or MX$1,000 to the places they pick, at least two; the first place to accept wins. Behind the `bids` flag, On in production since 2026-12-10 (MESITA-6574); Admin › Flags turns it off again. The money rules: Docs › Credits, [Bids](../credits/bids.md).

```mermaid
flowchart LR
  SEND["Send a bid"] --> LIVE["LIVE: the bonus falls 1 point a minute from 50% to 20%, then stays"]
  LIVE -->|"a place accepts and the card is charged"| BONUS["PAID, BONUS PENDING"]
  BONUS -->|"3 hours later"| COMPLETED["COMPLETED"]
  LIVE -->|"60 minutes, no place"| EXPIRED["EXPIRED"]
  LIVE -->|"the guest takes it back"| CANCELLED["CANCELLED"]
  LIVE -->|"the card is declined at accept"| FAILED["FAILED"]
  LIVE -.->|"Business: another place accepted"| TAKEN["TAKEN BY ANOTHER PLACE"]
```

| Status | Colour | When |
| --- | --- | --- |
| Live | Amber | Sent; no place has won it yet (also while the winning place's charge is going through) |
| Paid, bonus pending | Blue | A place accepted and the card was charged; the bonus lands 3 hours later |
| Completed | Green | The bonus landed |
| Expired | Grey | 60 minutes passed with no place |
| Cancelled | Grey | The guest took it back |
| Failed | Red | The guest's card was declined when a place accepted |
| Taken by another place | Grey | Business only: another place accepted it first |

**On the Business side** (Docs › Apps, [B2.6 Bids](../apps/business-app-bids.md)) the ticket is "Bid from Ana": The deal (Guest paid, Bonus, Credit you owe in red, You receive in green, and the pie) and What happened, the server's timeline (Came in, You accepted, Bonus lands, Ended). It opens from a row or `?open=<bidId>`.

Stored in `wallet_bids.status` (`live` · `accepting` · `accepted` · `expired` · `cancelled` · `failed`), read by `bidTicketStatus` on each request and never stored. The won bid's money is a `wallet_purchases` row with `voucher = 'bid'`, so the voucher machinery (credit, bonus hold, refunds, disputes) applies to it.
