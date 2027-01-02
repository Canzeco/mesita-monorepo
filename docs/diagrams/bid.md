# Bid

A guest offers a Small Bid (MX$200, +30%) or a Big Bid (MX$2,000, +40%) to 2 to 20 places for 10 minutes. The bonus is fixed. Each place answers Not now or Accept, and the first place to accept wins. Bids are not in the MVP: they are switched off ([what still runs, and how to bring them back](../bids/launching-bids.md)).

**Diagram:** [bid.mmd](bid.mmd). Cash offered to 2 to 20 places for 10 minutes at a fixed bonus: the first place to accept wins and the card is charged only then.

| Stored in `wallet_bids.status` | The guest reads | The other places read |
| --- | --- | --- |
| `live` | Live | Live |
| `accepting` | Live, "A place is accepting your bid" | Taken by another place |
| `accepted` | Paid, bonus pending, then Completed 3 hours later | Taken by another place |
| `failed`, `expired`, `cancelled` | Failed, Expired, Cancelled | The same |

- Nothing is charged until a place accepts. Failed, Expired and Cancelled cost nothing.
- A place that says Not now is out of that bid; when every place has answered, the bid is Expired at once.
- A card the bank refuses at a place's Accept takes only that place out: the bid is Live again for the others, and Failed only when none is left or the time is up.
- A guest has one live bid at a time.
- A place whose Partner account ends leaves every live bid at once; a bid sent only to that place is Expired then ([Partner account](commerce-account.md)).
- A place its owner is removing (Closing) leaves its live bids the same way ([Joining, transferring, removing a place](../managers/joining-and-handing-over.md#removing-a-place)).
- A won bid is then like a voucher: it can be Refunded or Disputed, and its credit is spent, given or settled the same way ([Voucher](voucher.md)).

Docs: [The bid lifecycle](../bids/lifecycle.md) · [The bid ticket](../bids/ticket.md)
