# Tickets

A **ticket** is one thing a guest did that booked a table or moved money: a reservation, a visit (a bill paid at the table), a voucher (credit bought ahead), a gift (credit sent to a friend) or a bid (cash offered to several places for credit). Every ticket stands on exactly one **status** at a time, and every screen shows that status the same way: one coloured box with one word, at the right of the ticket's row and under the headline of the ticket's own page. The word is the step the ticket stands on; the colour is one of five, and means the same thing on every ticket type.

All statuses live in one file, the **ticket catalog**: `packages/place-profile/src/lib/ticket-catalog.ts`. For each ticket type it lists the statuses, each with an English label (the same word in every language), a colour, whether it is final, and which statuses it may move to. The database stores its own older words (`pay_bills.status`, `wallet_purchases.status`, and so on); pure **mappers** in the catalog read a stored row into its catalog status. The Edge Functions run those mappers and send the answer as `ticket_status`, and every app draws the box from that field. No screen keeps a status word or colour of its own.

This folder holds the catalog and how it is shown. Each ticket type's own system, how its ticket moves from step to step, lives in that type's folder: [Reservations](../reservations/README.md), [Pay bill](../pay-bill/README.md) (visits), [Vouchers](../vouchers/README.md), [Gifts](../gifts/README.md) and [Bids](../bids/README.md).

## Topics

- [The catalog](the-catalog.md)
- [The five colours](the-five-colours.md)
- [Rules](rules.md)
- [What the screens show](what-the-screens-show.md)
- [Ticket pages on the phone](ticket-steps.md)
- [Monitor and admin tickets](monitor-tickets.md)
