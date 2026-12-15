# Who is calling

When someone phones Mesita's number, a3 has to know who they are before it says anything about a reservation, because a reservation tells where a person will be and when. a3 never asks: it reads the caller id the phone network gives (`system__caller_id`) and looks it up. This page covers the daily cap every inbound call takes first, the lookup and its four lanes, a line several places share, and why a caller cannot pretend to be someone else.

## First: the daily cap

Anyone can ring the number, and every call costs ElevenLabs and Twilio minutes. So a3's very first step, `inbound_call_take` (Edge Function `agent-caller-identify` with `expect: "call"`), takes one slot of the limit `inbound_calls_per_caller_day` through `limit_take`. The number is set on Admin › System › Limits ([Admins](../admins/README.md)).

- **Whose count.** A keyed hash (`PHONE_HASH_KEY`) of the caller's last 10 digits and their day in Mexico City's zone, never the number in clear (`_shared/reservations/inbound-cap.ts`). The count starts over at midnight. A withheld or unreadable number shares one count, so hiding the number does not lift the cap.
- **Over the cap** the tool answers 429 `capped` and the workflow's only way on is the `capped` step. a3 has already greeted (Twilio hands the call straight to ElevenLabs, so nothing of Mesita's runs before the greeting), then says «Por hoy ya no puedo atender más llamadas de este número. Por favor llame mañana. Hasta luego.» and hangs up, about ten seconds in all. The refusal is a row in `app_limit_hits`.
- **Failures.** A database error lets the call through: a broken counter never silences the line. A missing `PHONE_HASH_KEY` fails closed: the tool answers 500 and the call takes the `capped` step.

Pinned by `inbound-cap.test.ts` and `index.test.ts`.

## Then: the lookup picks the lane

The workflow calls `agent-caller-identify` twice, as two tools with a fixed `expect`, so a tool result picks the lane and the model never does: `inbound_identify_place` (404 unless the number is a place's line) and, on its failure, `inbound_identify_guest` (404 unless it is a guest's account). Numbers match on their last 10 digits, so +52, +521 and a bare number compare equal.

| Lane | Who | What a3 can do |
| --- | --- | --- |
| **place** | The number is a place's phone or its Reservations phone | Its upcoming book, find a table by a forgiving search, cancel one, propose a new time or party size for one; Business › Reservations for anything else. The place notes are in hand ([Place calls in](place-calls-in.md)) |
| **guest** | The number is a guest's account (`consumers.phone`) | Their newest reservations, cancel one (`a3_cancel_reservation`, `agent-guest-reservation-cancel`); changes are made in the app |
| **both** | One number is a place's line and a guest's account | It starts in the place lanes; one edge hops to the guest lanes when they call about their own reservation |
| **unknown** | Neither | One reservation by its 8-digit code, read-only (`get_reservation`, `agent-reservation-get`) |

A guest cancel that the server refuses (the table already ended, or its time passed) answers 409 with a `say` line, and a3 speaks that line rather than the error, never claiming it was cancelled (`CANCEL_REFUSED_GUEST` / `CANCEL_REFUSED_PLACE` in `closing.ts`).

## A shared desk

A place's number is matched with anything but digits between the digits (`placesByCallerLine` in `_shared/reservations/agent-tools.ts`), because Google stores place phones spaced ("+52 81 8335 6200"). When one line is several places' number, such as a restaurant group's reservations desk, it speaks for all of them: a3 names them together ("Ijen y Kaum Bali"), reads and searches every place's book (each reservation names its place), and may cancel or change any of their tables.

## No spoofing

The caller is the platform's caller id, never what they say, even with a name, a code or an urgent reason. A guest's number touches only that guest's reservations and a place's number only its own: the cancel tools check it again on the server and answer 403 otherwise (`guestOwnsTicket`, `placeOwnsTicket` in `agent-tools.ts`).

The unknown lane looks a reservation up by its 8-digit code only, never by name, so no caller can fish for another guest's table. It also sends the caller id: only the guest whose number is the reservation's hears the name, time, party size and notes; anyone else who has the code hears the place, the date and the state (`_shared/reservations/reservation-lookup.ts`). A place that dictates a code gets it looked up only inside its own book, by `a4_find_reservation`, never through `get_reservation`. Every agent's facts tell it to neither confirm nor deny another person's or place's reservation.

Pinned by unit tests and the simulated calls "spoof: cannot touch another guest's table", "spoof: unknown number asks by name", "spoof: cannot touch another place's table", and a2's "tells a stranger nothing" for a third person on a call out. Not covered: a caller id forged on the phone network itself.
