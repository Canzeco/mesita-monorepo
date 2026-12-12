# The bid ticket

Every bid has a ticket: the record the guest sees in Tickets › Bids and the place sees in Monitor › Bids. Its status is worked out on every read from the stored bid and the clock, never stored itself. A bid is live while places can still take it, paid with the bonus pending once a place won it, and completed when the bonus lands; otherwise it ends expired, cancelled or failed. The ticket rules shared by every kind of ticket are [Tickets](../tickets/README.md).

```mermaid
flowchart LR
  SEND["Send a bid"] --> LIVE["LIVE: the bonus falls 2 points a minute from 50% to 20%"]
  LIVE -->|"a place accepts and the card is charged"| BONUS["PAID, BONUS PENDING"]
  BONUS -->|"1 hour later"| COMPLETED["COMPLETED"]
  LIVE -->|"15 minutes, no place"| EXPIRED["EXPIRED"]
  LIVE -->|"the guest takes it back"| CANCELLED["CANCELLED"]
  LIVE -->|"the card is declined at accept"| FAILED["FAILED"]
  LIVE -.->|"Business only: another place accepted"| TAKEN["TAKEN BY ANOTHER PLACE"]
```

| Status | Colour | When |
| --- | --- | --- |
| Live | Amber | Sent and not yet won; also while the winning place's charge is going through |
| Paid, bonus pending | Blue | A place accepted and the card was charged; the bonus lands 1 hour later |
| Completed | Green | The bonus landed |
| Expired | Grey | 15 minutes passed with no place, or the bid is past its time and not yet swept |
| Cancelled | Grey | The guest took it back, or closed their account |
| Failed | Red | The guest's card was declined (or its saved card was gone) when a place accepted |
| Taken by another place | Grey | Business only: another place accepted it, or is charging it |

## Stored state and shown status

`wallet_bids.status` stores the bid's step: `live` · `accepting` · `accepted` · `expired` · `cancelled` · `failed`. `bidTicketStatus` in the ticket catalog (`packages/place-profile/src/lib/ticket-catalog.ts`, copied to `_shared/tickets/catalog.ts`) turns it into the status on each read:

- `live` reads Live, or Expired once past `expires_at`;
- `accepting` reads Live, or Taken for any other place;
- `accepted` reads Paid, bonus pending until the bonus is available, then Completed; Taken for any other place;
- `expired`, `cancelled` and `failed` read as themselves.

The won bid's money is a `wallet_purchases` row with `voucher = 'bid'`, so the voucher machinery (credit, bonus wait, refunds, disputes, closure refunds) applies to it. A refund after Completed is not a bid status.

## Where it shows

- **The guest:** Tickets › Bids and the bid ticket at `/me/bid?id=`, with a timeline Bid made → Accepted → Paid → Bonus lands ([Bid Credits on the phone](mobile-app.md)). A won bid shows there once: the wallet read gives every ledger line its purchase's `voucher` key, and Tickets › Vouchers leaves out the `bid` lines (the credit and its bonus). The credit still counts in the place's balance and on its Loyalty Card.
- **The place:** "Bid from Ana", with The deal (Guest paid, Bonus, Credit you owe in red, You receive in green, the pie) and What happened, the server's `timeline` (Came in, You accepted, Bonus lands, Ended), opened from a row or `?open=<bidId>` ([Bids on the Business side](business-app.md)).
