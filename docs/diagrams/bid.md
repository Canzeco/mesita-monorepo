# Bid

A guest offers the same cash to 2 to 20 places for an hour. The bonus falls from 50% to 20%, and the first place to accept wins. **Bids are off at launch**: guests see Coming soon on Pay ([why, and how to open them](../bids/launching-bids.md)).

**Diagram:** [bid.mmd](bid.mmd). Cash offered to 2 to 20 places for an hour: the first place to accept wins and the card is charged only then.

| Stored in `wallet_bids.status` | The guest reads | The other places read |
| --- | --- | --- |
| `live` | Live | Live |
| `accepting` | Live, "A place is accepting your bid" | Taken by another place |
| `accepted` | Paid, bonus pending, then Completed 1 hour later | Taken by another place |
| `failed`, `expired`, `cancelled` | Failed, Expired, Cancelled | The same |

- Nothing is charged until a place accepts. Failed, Expired and Cancelled cost nothing.
- A guest has one live bid at a time.
- A place whose Commerce account ends leaves every live bid at once; a bid sent only to that place is Expired then ([Commerce account](commerce-account.md)).
- A place its owner is removing (Closing) leaves its live bids the same way ([Joining, transferring, removing a place](../managers/joining-and-handing-over.md#removing-a-place)).
- A won bid is then like a voucher: it can be Refunded or Disputed, and its credit is spent, given or settled the same way ([Voucher](voucher.md)).

Docs: [The bid lifecycle](../bids/lifecycle.md) · [The bid ticket](../bids/ticket.md)
