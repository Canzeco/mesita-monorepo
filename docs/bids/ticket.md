# The bid ticket

> **Not in the MVP** (MESITA-8235): bids are [switched off](launching-bids.md). This is how they work when on.

Every bid has a ticket: the record the guest sees in Tickets › Bids and the place sees in Bids. Its status is worked out on every read from the stored bid, its purchase and the clock, never stored itself. A bid is live while places can still take it, paid with the bonus pending once a place won it, and completed when the bonus lands; otherwise it ends expired, cancelled or failed. The same record holds each place's own answer (Not now, Card declined, Accepted). A won bid whose money went back reads refunded, and one the cardholder's bank disputes reads disputed, as a voucher does. The ticket rules shared by every kind of ticket are [Tickets](../tickets/README.md).

The states and who moves them are [The bid lifecycle](lifecycle.md); this page is the status each read shows.

| Status | Colour | When |
| --- | --- | --- |
| Live | Amber | Sent and not yet won; also while the winning place's charge is going through |
| Paid, bonus pending | Blue | A place accepted and the card was charged; the bonus lands 3 hours later |
| Completed | Green | The bonus landed |
| Expired | Grey | 10 minutes passed with no place, every place answered Not now, or the bid is past its time and not yet swept |
| Cancelled | Grey | The guest took it back, or closed their account |
| Failed | Red | The guest's card was declined (or its saved card was gone) at a place's Accept, and no other place was left to accept |
| Taken by another place | Grey | Business only: another place accepted it, or is charging it |
| Refunded | Grey | Won, then the money went back to the card, whole or in part, and the credit was taken back |
| Disputed | Red | Won, and the cardholder's bank opened a dispute that is still open, or lost it before the credit was taken back |

## Stored state and shown status

`wallet_bids.status` stores the bid's step: `live` · `accepting` · `accepted` · `expired` · `cancelled` · `failed`. `bidTicketStatus` in the ticket catalog (`packages/place-profile/src/lib/ticket-catalog.ts`, copied to `_shared/tickets/catalog.ts`) turns it into the status on each read:

- `live` reads Live, or Expired once past `expires_at`;
- `accepting` reads Live, or Taken for any other place; the guest's read (`bidView`) also says `accepting: true` then, so the phone can say a place is accepting;
- `accepted` reads its purchase first, by the voucher's rule (`voucherTicketStatus`): Refunded when the purchase is `refunded`, `partly_refunded` or `needs_review` after payment; Disputed while a dispute is open on a purchase that still holds money, or once it is lost on a `paid` one. A whole refund outranks a dispute. Otherwise Paid, bonus pending until the bonus is available, then Completed. Taken for any other place, whatever the purchase says;
- `expired`, `cancelled` and `failed` read as themselves.

A place's answer (`wallet_bid_places.answer`) is not a ticket status. The guest's read gives it per place (`waiting`, `not_now`, `card_declined`, `accepted`, `no_answer`) and the place's read as `your_answer`; a bid whose card was refused at one place and is open for the others still reads Live.

The won bid's money is a `wallet_purchases` row with `voucher = 'bid'` (`wallet_bids.purchase_id`), so the voucher machinery (credit, bonus wait, refunds, disputes) applies to it. Refunded and Disputed are not stored on the bid: `wallet_bids.status` stays `accepted`, and every bid read (`BID_COLUMNS` in `_shared/wallet/bid-view.ts`, used by the guest's `consumer-bids-list` and the place's `business-bid-list`) embeds the purchase's `status`, `dispute_status` and `paid_at` so `bidView` can pass them to `bidTicketStatus`. The words are the catalog's and stay English in every language.

A refund made in Stripe or a lost dispute returns none of Mesita's 5% ([Mesita's fee on bids](mesitas-fee.md)).

## Where it shows

- **The guest:** Tickets › Bids and the bid ticket at `/tickets/bid?id=`, with its steps and what happened ([Bid Credits on the phone](mobile-app.md)). A won bid shows there once: the wallet read gives every ledger line its purchase's `voucher` key, and Tickets › Vouchers leaves out the `bid` lines (the credit and its bonus). The credit still counts in the place's balance and on its Loyalty Card. A refunded or disputed bid adds one line on what happened to the money, its list ends at Refunded (or Disputed) with no bonus step, its row shows the price instead of the credit, and it offers no Reserve a table.
- **The place:** "Bid from Ana", with The deal (Size, Guest paid, Bonus, You owe in red, You receive in green, the pie) and What happened, the server's `timeline` (Came in, You accepted, Bonus lands, Ended), opened from a row or `?open=<bidId>` ([Bids on the Business side](business-app.md)). A refunded or disputed bid shows a line under the badge ("The guest's money went back to their card…" / "The guest's bank opened a dispute on this charge.") and its timeline stops at You accepted.
