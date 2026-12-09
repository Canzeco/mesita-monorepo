# 4. Reservation

The most complex ticket (MESITA-5282). Three AI phone agents work it (`elevenlabs/fleet.json`): **a1** calls the place (book, move, release), **a2** calls the guest (news, counter-offers, reminder), **a3** answers inbound calls to Mesita, from guests and from places (cancel, change). The server stores `reservations.status` (pending · confirmed · declined · cancelled · unreachable · unresolved) plus the call's own fields (`alternatives`, `cancelled_by`, `modification_of` on the row; the calls in `reservation_calls`, the place's proposals in `reservation_changes`; the functions still read them as one flat reservation with `attempts_state` and `change_state`); the app shows ONE status, the catalog's, from the list's `ticket_status` (MESITA-5580); the other fields only write the note under the booking (the phone's `features/reservations/notes.ts`). Code: the phone's `features/reservations/status.ts`.

```mermaid
flowchart TB
  RESERVE["Guest taps Reserve"] --> PENDING["PENDING: requested, no call on the line"]
  PENDING -->|"a1 calls the place, now or at the next try"| CALLING["CALLING: an agent is on the phone with the place"]
  CALLING -->|"no answer: retry; 6 tries by default (now, 5 min later, then four half-hourly while open; Admin sets 1 to 20)"| PENDING
  CALLING -->|"place offers other times: the guest picks, said in the note"| PENDING
  CALLING -->|"place says yes"| CONFIRMED["CONFIRMED"]
  PENDING -->|"guest picks one offered time"| CONFIRMED
  CALLING -->|"place says no"| DECLINED["DECLINED"]
  CALLING -->|"every try rang out, an unclear call, a wrong number, an outage, a failed move"| EXPIRED["EXPIRED"]
  PENDING -->|"nobody picks in time, or its time came"| EXPIRED
  CONFIRMED -->|"guest reschedules: the old table holds until the place says yes"| PENDING
  CONFIRMED -->|"place asks to change it: accept or keep, said in the note"| CONFIRMED
  CONFIRMED -->|"4 h after its time"| COMPLETED["COMPLETED"]
  PENDING -->|"guest cancels"| CANCELLED["CANCELLED"]
  CALLING -->|"guest cancels"| CANCELLED
  CONFIRMED -->|"guest cancels, or the place calls to cancel"| CANCELLED
```

Alongside, never a status of its own: a2 may call the guest with the news (if they chose calls), and an optional reminder call about 3 h before the table (off by default). Notice calls back to the place (releasing a cancelled table or unpicked offers) change nothing the guest sees.

| Status | Colour | When |
| --- | --- | --- |
| Pending | Amber | Requested, and no call is on the line: Mesita will call at the next try (5 min after no answer; later after an outage or the place's daily call cap). The note says when. |
| Calling | Blue | An agent is on the phone with the place now (the booking call is running). It reads Pending again when the call ends without an answer. A table being moved reads Pending or Calling like any other; the note says the old table holds. |
| Pending or Confirmed (no status of its own) | Amber or Green | The guest must answer: the place offered other times (pending with offers, no call running), or asked to change a confirmed table (change proposed, not expired) |
| Confirmed | Green | The place said yes and the time is still ahead |
| Completed | Green | 4 hours after its time (until then a confirmed table stays Confirmed and Upcoming: you're still at the table). The list row and the page say the same (MESITA-5314, MESITA-5315). |
| Cancelled | Grey | The guest cancelled (app or by phone) |
| Cancelled (the note says the place cancelled) | Grey | The place called Mesita to cancel a confirmed table (cancelled_by = business) |
| Declined | Red | The place declined (status declined) |
| Expired (the note says the place did not answer) | Grey | Every try rang out (status unreachable) |
| Expired | Grey | Any other ending: an unclear call, a wrong number, an outage, offers nobody picked, a failed move, or its time came before the place confirmed (status unresolved, or still pending past its time) |
