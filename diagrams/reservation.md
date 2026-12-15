# Reservation

A guest asks for a table; Mesita's phone agent calls the place and gets the answer. A reservation moves no money.

```mermaid
stateDiagram-v2
  [*] --> Pending: the guest taps Reserve
  Pending --> Calling: the agent calls the place
  Calling --> Pending: no answer, it tries again later
  Calling --> Pending: the place offers other times
  Pending --> Confirmed: the guest picks an offered time
  Calling --> Confirmed: the place says yes
  Calling --> Declined: the place says no
  Calling --> Expired: every try failed
  Pending --> Expired: nobody picks, or its time came
  Confirmed --> Pending: the guest asks for another time
  Confirmed --> Completed: 4 hours after its time
  Pending --> Cancelled: the guest cancels
  Calling --> Cancelled: the guest cancels
  Confirmed --> Cancelled: the guest or the place cancels
  Completed --> [*]
  Declined --> [*]
  Expired --> [*]
  Cancelled --> [*]
```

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
