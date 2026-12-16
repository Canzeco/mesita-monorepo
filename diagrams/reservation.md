# Reservation

A guest asks for a table; Mesita's phone agent calls the place and gets the answer. A reservation moves no money. It wears a ticket's design and stands beside the four tickets (voucher, bid, visit, [refund](refund.md)) without being one.

**Diagram:** [reservation.mmd](reservation.mmd). A guest asks for a table, Mesita's phone agent calls the place, and the reservation ends Completed, Declined, Expired or Cancelled.

| The guest reads | Stored in `reservations.status` |
| --- | --- |
| Pending, Calling | `pending` |
| Confirmed, Completed | `confirmed` |
| Declined | `declined` |
| Cancelled | `cancelled`, or `unreachable` when the place never answered |
| Expired | `unresolved`, or a `pending` one whose time passed |

- When nobody answers, Mesita calls again: once at a place that was open, twice at one that was closed (30 minutes after it opens, then 15 minutes later).
- While the guest asks for another time, the old table holds until the place agrees.
- If the place asks to change a confirmed table, it stays Confirmed while the guest answers.

Docs: [The reservation ticket](../docs/reservations/ticket.md) · [The paths, end to end](../docs/reservations/paths-end-to-end.md)
