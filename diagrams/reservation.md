# Reservation

A guest asks for a table; Mesita's phone agent calls the place and gets the answer. A reservation moves no money.

**Diagram:** [reservation.mmd](reservation.mmd). A guest asks for a table, Mesita's phone agent calls the place, and the reservation ends Completed, Declined, Expired or Cancelled.

| The guest reads | Stored in `reservations.status` |
| --- | --- |
| Pending, Calling | `pending` |
| Confirmed, Completed | `confirmed` |
| Declined | `declined` |
| Cancelled | `cancelled` |
| Expired | `unreachable`, `unresolved`, or a `pending` one whose time passed |

- While the guest asks for another time, the old table holds until the place agrees.
- If the place asks to change a confirmed table, it stays Confirmed while the guest answers.

Docs: [The reservation ticket](../docs/reservations/ticket.md) · [The paths, end to end](../docs/reservations/paths-end-to-end.md)
