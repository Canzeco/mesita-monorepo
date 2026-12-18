# What the screens show

Four surfaces draw ticket statuses: the Business Monitor on the web, the same Monitor on the phone's Business side, the phone's guest screens, and the admin console. All of them look the status up in [the catalog](the-catalog.md) by the server's key, and none keeps a status word or colour rule of its own. Red is a status colour (a Declined reservation, a Cancelled visit, a Failed or Disputed voucher), drawn with the brand's `--status-red` token like the other four.

## The Business Monitor (web)

The Monitor is the place's log of visits, vouchers and gifts in the Business Console ([Business app](../business-app/monitor.md)).

- **Rows.** Visits, Vouchers and Gifts rows say the catalog's label in the catalog's colour, keyed by the row's `ticket_status`. `rowTicket()` in `apps/web-business/src/lib/monitor-status.ts` looks the key up, and `StatusBox` and `VisitBadge` in `components/place-manage/VoucherBadge.tsx` draw it. A key the catalog does not hold reads as its raw word in grey.
- **A Cancelled visit** shows its reason in the catalog's words, from `cancel_reason`. `place_monitor_list` also answers `cancel_note`, the waiter's note, on paid and ended rows alike; the console reads it with `cancelNote()`, only on a Cancelled visit. The row's grey line reads time · reason (`VisitRows.tsx`), and the visit's modal (`VisitBreakdown.tsx`) shows the reason with the note under it as plain text, never markup.
- **No waiter.** A Visits row names no waiter: a waiter has no name or code.
- **A part refund** says the part ("Refunded MX$200 of MX$1,000", from `voucherRefundedLabel` on the row's `amount_cents` and `refunded_cents`), so the Status column, the row's line, the voucher ticket and the CSV all say the same words.
- **Grants and pins.** `place_monitor_list` and `place_visit_rows` are service-role only; `business-place-monitor-list` passes the payload through. pgTAP `monitor_bill_status.test.sql` pins that no row names a waiter, the reason and note as written, the null note, and the service-role grant.

## The Monitor on the phone's Business side

The phone app's Business side reads the same `business-place-monitor-list` and draws the same boxes. `apps/mobile/business/src/features/business/monitor/model.ts` holds its own `rowTicket()` and `cancelNote()`, with the same rules as the web (unknown key in grey, a part refund says the part), and `monitor/voucher.ts` builds the voucher ticket ([Mobile app](../mobile-app/business-side.md)).

## The phone's guest screens

- **Boxes.** Every status box on Tickets takes its label and colour from the catalog, keyed by the server's `ticket_status` (`lib/ticket-status.ts`, `components/status-box.tsx`). An answer without the field (a cached read) is read by the catalog's own mapper, so a box is never blank.
- **The clock.** A pending table whose time came reads Expired, and a confirmed one reads Completed four hours after its time, even on a list left open.
- **Upcoming and Past.** Me › Reservations files a reservation under Upcoming until its status is final and under Past after (`isOver` in `apps/mobile/shared/src/features/reservations/status.ts` reads the catalog's final flag), never by the colour: a Completed table is green and a Declined one red, and both are Past.
- **Notes, never a second status.** Extra facts are a quiet line, not a second box. On a reservation's card: when Mesita calls next, that the place offered other times or asked for a change, that a table is being moved, who cancelled, why it ended. On a gift's line: who sent or took it (a taken gift's credit lands at once, so the phone's "Ready in" note never shows). On a visit: credit taken back or given back, and on its page why a Cancelled one ended.
- **The Home card.** Its red button says a live table's catalog label (Pending, Calling, Confirmed) in place of Reserve.

What each ticket page shows: [Ticket pages on the phone](ticket-steps.md).

## The admin console

- **Admin › Tickets** draws each visit, voucher and gift from the catalog key that `admin-tickets-list` answers as `status`. Its Reservations tab draws each row's chip from the `ticket_status` of `admin-reservations-list`, so a running call reads Calling and a waiting ticket Pending.
- **Admin › Issues** draws each disputed purchase's chip from the `ticket_status` that `admin-voucher-sales-get` returns. `voucherDisputes` in `_shared/admin/voucher-sales.ts` reads the purchase through `voucherTicketStatus`, with the bonus time from `wallet_entries`, so the chip says Disputed, Refunded, Completed, or Paid, bonus pending. The bank's own dispute word stays in the sentence under the amount. Each dispute row carries `refunded_cents`, and a Refunded chip says the part when only a part went back. A lost dispute that still reads Disputed says "Lost: the credit is not taken back yet" (`VoucherDisputeAlertCard.tsx`).
- **The chip** is the admin kit's `StatusChip` (`apps/web-admin/src/components/admin-ui/chip.tsx`). It looks the key up in the catalog and draws it in the status tokens, with an optional `label` for the catalog's longer wording. A key the catalog does not hold reads Unknown, never the raw word.
