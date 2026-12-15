# Tickets

A **ticket** is one thing a guest did that booked a table or moved money: a reservation, a visit (a bill paid at the table), a voucher (credit bought ahead), a gift (credit sent to a friend) or a bid (cash offered to several places for credit). A sixth type, the refund, is the place's rather than the guest's: what a closed place owes its guests. Every ticket stands on exactly one **status** at a time, and every screen shows that status the same way: one coloured box with one word, at the right of the ticket's row and under the headline of the ticket's own page. The word is the step the ticket stands on; the colour is one of five, and means the same thing on every ticket type.

All statuses live in one file, the **ticket catalog**: `packages/place-profile/src/lib/ticket-catalog.ts`. For each ticket type it lists the statuses, each with an English label (the same word in every language), a colour, whether it is final, and which statuses it may move to. The database stores its own older words (`pay_bills.status`, `wallet_purchases.status`, and so on); pure **mappers** in the catalog read a stored row into its catalog status. The Edge Functions run those mappers and send the answer as `ticket_status`, and every app draws the box from that field. No screen keeps a status word or colour of its own.

This folder holds the catalog and how it is shown. Each ticket type's own system, how its ticket moves from step to step, lives in that type's folder: [Reservations](../reservations/README.md), [Pay bill](../pay-bill/README.md) (visits), [Vouchers](../vouchers/README.md), [Gifts](../gifts/README.md), [Bids](../bids/README.md) and [Closure](../closure/refund-ticket.md) (refunds).

## The four money tickets side by side

A reservation moves no money, and a refund moves it by bank transfer, outside Mesita; the other four are below. Each type's own lifecycle is in its folder; the bid's is [The bid lifecycle](../bids/lifecycle.md).

|  | Voucher | Bid | Visit | Gift |
| --- | --- | --- | --- | --- |
| Who starts | The guest buys | The guest sends to 2–10 places | The guest shows a QR, the waiter scans it | The guest sends a link |
| Who confirms | The bank | An owner's Accept, then the bank | The guest's Pay, the waiter's Receive | A friend takes it |
| When money moves | At Buy | At Accept, never at Send | At Pay (credit, cash or card) | Never: only credit moves |
| Bonus | Fixed by Mesita's package | Falls 50% → 20% | None | None |
| Wait | Bonus 3 hours | Bonus 1 hour | None | None; the friend's credit lands at once |
| Clock | The pay window | 1 hour to be accepted | 10 minutes | None; a link never expires |
| Mesita's fee | 5% of the price | 10% of the price | 5% of the card part; none on credit or cash | None |
| Ends as | Completed · Failed · Refunded · Disputed | Completed · Expired · Cancelled · Failed · Refunded · Disputed; a place that lost the race reads Taken by another place | Completed · Cancelled | Received · Taken back |
| The guest is told | Credit arrived, bonus arrived | Accepted, bonus arrived, card declined, expired | Bill paid | Nothing |
| The place is told | Nothing (Monitor refreshes) | The owner, three pushes per bid | On the waiter's phone | Nothing |

Every Mesita fee is taken at the charge as Stripe's application fee, and only while `money_config.collect_fee` is on; it is off today, so no charge carries one ([Pricing › Mesita's fee](../pricing/mesitas-fee.md)).

## Topics

- [The catalog](the-catalog.md)
- [The five colours](the-five-colours.md)
- [Rules](rules.md)
- [What the screens show](what-the-screens-show.md)
- [Ticket pages on the phone](ticket-steps.md)
- [Monitor and admin tickets](monitor-tickets.md)
