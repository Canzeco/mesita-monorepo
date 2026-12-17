# Calls to guests

**State: built, then removed** (Pato, 2026-12-17: "calls to guests is gone, only notifications", then "remove it. its zombie now"; switched off in MESITA-7235, removed in MESITA-7294 and MESITA-7295). Mesita phones restaurants. It never phones a guest. The agent and its code are deleted, and git still has them.

## What it is

A voice agent that calls the guest with news about their table. It was the third of Mesita's phone agents: **Outbound to Guest**, called a2 in the code. The other two stay live: Outbound to Place (a1), which calls restaurants, and Inbound from Place (a3), which answers when a restaurant calls.

## What a guest gets today instead

A notification on the phone, a row in Me › Notifications, and the answer on the reservation itself. That covers every case a call did: confirmed, declined, other times offered, no answer, and cancelled by the place ([What Mesita sends](../docs/notifications/what-mesita-sends.md)).

## How it worked

| Call | When it rang |
| --- | --- |
| The place cancelled | Always, for a confirmed table, with an apology |
| Confirmed | Only for a booking that asked for a call |
| Other times offered | Same; 15 minutes after the notification, if the guest had not picked |
| No table | Same; on every end without a table |
| Reminder | About three hours before the table. Never switched on |

- **Who asked for a call:** every booking made by phoning Mesita, and some old builds of the app. The app stopped asking in December 2026.
- **On the call**, the agent waited for the guest to speak, asked if it was them, and said nothing about the place or the time until they said yes. The guest could accept, pick one of the offered times, ask for another, or cancel.
- **Tries:** now, 10 minutes later and 1 hour later. Only from 09:00 to 22:00 at the place, unless the table was under 6 hours away, and never in the last 30 minutes.
- **If nobody answered**, the app was enough. The guest was not called again.

## What is closed with it

**Booking by phone.** Anyone could call Mesita's number and ask for a table, and the answer came back as a call. With no calls to guests, a caller with no account would never hear the answer. So the line now says that tables are asked for in the app, and serves restaurants only ([Mesita Line](mesita-line.md), removed).

## What was removed

Removed in MESITA-7294, all in git before that merge:

- **The agent** a2 (`reservationist/a2.ts`), its tools `a2_confirm_reservation` and `a2_cancel_reservation`, their Edge Functions `agent-confirmer-reservation-confirm` and `agent-confirmer-reservation-cancel` (`guest-answer.ts`), and its simulated calls.
- **The switch** `guestCalls.open` (`guest-calls.ts`). A new booking is always stored as "tell me in the app" (`reservation-book-input.ts`), and a place's cancellation arms no call (`place-lane.ts`).
- **The calls:** `call-leg-guest.ts` (the news and the reminder) and the guest's side of `call-leg-notice.ts` (the cancellation). The engine closes any guest call a ticket still owes as skipped, without dialling (`call-launch.ts`).

- **The scheduling** of a guest's call: `reservation-callback.ts`, `reservation-reminder.ts`, `notBookedCall` in `reservation-dead-end.ts`, the `callback` and `reminder` legs and the `reminder` config, removed in MESITA-7295. Their columns and rows (`consumer_notify`, `confirm_notify`, the `callback` and `reminder` call rows, the `guest_cancel` subkind) were dropped in MESITA-7296.

## Why it went

- A notification is instant, free and quiet. A call costs money, interrupts, and is often not answered from an unknown number.
- The app already shows everything the call said.
- One less agent to test before the launch.

**The risk:** a guest who did not allow notifications only learns the answer by opening the app. A place's cancellation is the case that hurts most.

## When to bring it back

When real guests miss a cancellation because they did not see the notification, or when booking by phone comes back. **Suggestion:** bring back only the call for a place's cancellation first.

## Steps to bring it back

1. Decide which calls return: all, or only the place's cancellation.
2. Bring back a2 and the calls from git, behind a switch.
3. Update the tests that say no guest is ever called: `call-launch.test.ts`, `reservation-cancel.test.ts` and `reservation-cap.test.ts`.
4. Run a2's simulated calls, then call a real phone with a test booking ([Simulated calls](../docs/voice-agent/simulated-calls.md)).
5. Move these facts back to `docs/voice-agent/` and delete this file.

## Open questions

- Would a text message or WhatsApp do the job better than a call, for a guest with no notifications?
- Should the app ask again for notifications right after the first booking?

## Where the detail lives

[A reservation's calls](../docs/voice-agent/reservation-calls.md) · [The agents](../docs/voice-agent/the-agents.md) · [Notifications](../docs/notifications/README.md) · [Mesita Line](mesita-line.md).
