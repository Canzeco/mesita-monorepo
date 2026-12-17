# Calls to guests

**State: built, switched off** (Pato, 2026-12-17: "calls to guests is gone, only notifications"). Mesita phones restaurants. It never phones a guest.

## What it is

A voice agent that calls the guest with news about their table. It is the third of Mesita's phone agents: **Outbound to Guest**, called a2 in the code. The other two stay live: the one that calls restaurants, and the one that answers when a restaurant calls.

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

**Booking by phone.** Anyone could call Mesita's number and ask for a table, and the answer came back as a call. With no calls to guests, a caller with no account would never hear the answer. So the line now says that tables are asked for in the app. A guest calling from their own number can still hear and cancel their tables, and restaurants use the line as before ([Mesita Line](mesita-line.md)).

## What exists today

- **The switch:** `guestCalls.open` in `supabase/supabase/functions/_shared/reservations/guest-calls.ts`. It is off, and it is read in four places:
  - a new booking is stored as "tell me in the app", whatever an old build asks for (`reservation-book-input.ts`);
  - a place's cancellation sends the notification and arms no call (`place-lane.ts`);
  - the engine closes any call owed to a guest as skipped, without dialling (`call-launch.ts`);
  - the phone line does not look for a place or book a table (`guest-line.ts`).
- **The code of the calls:** `call-leg-guest.ts` (the news and the reminder), the guest's side of `call-leg-notice.ts` (the cancellation), `reservation-callback.ts` (tries and quiet hours) and `notBookedCall` in `reservation-dead-end.ts`.
- **The agent** a2 is still on ElevenLabs, with its words in `reservationist/a2.ts` and its simulated calls.

## Why it waits

- A notification is instant, free and quiet. A call costs money, interrupts, and is often not answered from an unknown number.
- The app already shows everything the call said.
- One less agent to test before the launch.

**The risk:** a guest who did not allow notifications only learns the answer by opening the app. A place's cancellation is the case that hurts most.

## When to bring it back

When real guests miss a cancellation because they did not see the notification, or when booking by phone comes back. **Suggestion:** bring back only the call for a place's cancellation first.

## Steps to bring it back

1. Decide which calls return: all, or only the place's cancellation.
2. Set `guestCalls.open` to true. If only some return, split the switch first.
3. Update the tests that say no guest is ever called: `call-launch.test.ts`, `reservation-cancel.test.ts` and `reservation-cap.test.ts`.
4. Run a2's simulated calls, then call a real phone with a test booking ([Simulated calls](../docs/voice-agent/simulated-calls.md)).
5. Move these facts back to `docs/voice-agent/` and delete this file.

## Open questions

- Would a text message or WhatsApp do the job better than a call, for a guest with no notifications?
- Should the app ask again for notifications right after the first booking?

## Where the detail lives

[A reservation's calls](../docs/voice-agent/reservation-calls.md) · [Three agents](../docs/voice-agent/three-agents.md) · [Notifications](../docs/notifications/README.md) · [Mesita Line](mesita-line.md).
