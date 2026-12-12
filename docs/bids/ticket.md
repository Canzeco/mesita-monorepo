# The bid ticket

Every bid has a ticket: the record the guest sees in Tickets › Bids and the place sees in Bids. Its status is worked out on every read from the stored bid, its purchase and the clock, never stored itself. A bid is live while places can still take it, paid with the bonus pending once a place won it, and completed when the bonus lands; otherwise it ends expired, cancelled or failed. A won bid whose money went back reads refunded, and one the cardholder's bank disputes reads disputed, as a voucher does. The ticket rules shared by every kind of ticket are [Tickets](../tickets/README.md).

```mermaid
flowchart LR
  SEND["Send a bid"] --> LIVE["LIVE: the bonus falls 2 points a minute from 50% to 20%"]
  LIVE -->|"a place accepts and the card is charged"| BONUS["PAID, BONUS PENDING"]
  BONUS -->|"1 hour later"| COMPLETED["COMPLETED"]
  LIVE -->|"15 minutes, no place"| EXPIRED["EXPIRED"]
  LIVE -->|"the guest takes it back"| CANCELLED["CANCELLED"]
  LIVE -->|"the card is declined at accept"| FAILED["FAILED"]
  LIVE -.->|"Business only: another place accepted"| TAKEN["TAKEN BY ANOTHER PLACE"]
  BONUS -->|"a refund"| REFUNDED["REFUNDED"]
  COMPLETED -->|"a refund"| REFUNDED
  BONUS -->|"the bank opens a dispute"| DISPUTED["DISPUTED"]
  COMPLETED -->|"the bank opens a dispute"| DISPUTED
  DISPUTED -->|"won: back"| COMPLETED
  DISPUTED -->|"lost: the credit is taken back"| REFUNDED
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
| Refunded | Grey | Won, then the money went back to the card, whole or in part, and the credit was taken back |
| Disputed | Red | Won, and the cardholder's bank opened a dispute that is still open, or lost it before the credit was taken back |

## Stored state and shown status

`wallet_bids.status` stores the bid's step: `live` · `accepting` · `accepted` · `expired` · `cancelled` · `failed`. `bidTicketStatus` in the ticket catalog (`packages/place-profile/src/lib/ticket-catalog.ts`, copied to `_shared/tickets/catalog.ts`) turns it into the status on each read:

- `live` reads Live, or Expired once past `expires_at`;
- `accepting` reads Live, or Taken for any other place; the guest's read (`bidView`) also says `accepting: true` then, so the phone can say a place is accepting (MESITA-6770);
- `accepted` reads its purchase first, by the voucher's rule (`voucherTicketStatus`): Refunded when the purchase is `refunded`, `partly_refunded` or `needs_review` after payment; Disputed while a dispute is open on a purchase that still holds money, or once it is lost on a `paid` one. A whole refund outranks a dispute. Otherwise Paid, bonus pending until the bonus is available, then Completed. Taken for any other place, whatever the purchase says;
- `expired`, `cancelled` and `failed` read as themselves.

The won bid's money is a `wallet_purchases` row with `voucher = 'bid'` (`wallet_bids.purchase_id`), so the voucher machinery (credit, bonus wait, refunds, disputes, closure refunds) applies to it. Refunded and Disputed are not stored on the bid: `wallet_bids.status` stays `accepted`, and every bid read (`BID_COLUMNS` in `_shared/wallet/bids.ts`, used by the guest's `consumer-bids-list` and the place's `business-bid-list`) embeds the purchase's `status`, `dispute_status` and `paid_at` so `bidView` can pass them to `bidTicketStatus`. The words are the catalog's and stay English in every language.

A refunded bid owes Mesita no fee and a partly refunded one owes it on what the place kept ([Mesita's 10% fee on bids](mesitas-fee.md)).

## Where it shows

- **The guest:** Tickets › Bids and the bid ticket at `/me/bid?id=`, with a timeline Bid made → Accepted → Paid → Bonus lands ([Bid Credits on the phone](mobile-app.md)). A won bid shows there once: the wallet read gives every ledger line its purchase's `voucher` key, and Tickets › Vouchers leaves out the `bid` lines (the credit and its bonus). The credit still counts in the place's balance and on its Loyalty Card. A refunded or disputed bid adds one line on what happened to the money, its timeline ends Paid → Refunded (or Disputed) with no bonus step, its row shows the price instead of the credit, and it offers no Reserve a table.
- **The place:** "Bid from Ana", with The deal (Guest paid, Bonus, Credit you owe in red, You receive in green, the pie) and What happened, the server's `timeline` (Came in, You accepted, Bonus lands, Ended), opened from a row or `?open=<bidId>` ([Bids on the Business side](business-app.md)). A refunded or disputed bid shows a line under the badge ("The guest's money went back to their card…" / "The guest's bank opened a dispute on this charge.") and its timeline stops at You accepted.
