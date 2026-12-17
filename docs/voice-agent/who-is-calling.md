# Who is calling

When someone phones Mesita's number, a3 (Inbound from Any) has to know who they are before it says anything about a reservation, because a reservation tells where a person will be and when. a3 never asks: it reads the caller id the phone network gives (`system__caller_id`) and looks it up among the places' saved numbers, then among the guests' verified numbers. This page covers the daily cap every inbound call takes first, the place lookup, what any other number hears, a line several places share, and why a caller cannot pretend to be someone else. The guest lookup is [Guest calls in](guest-calls-in.md).

## First: the daily cap

Anyone can ring the number, and every call costs ElevenLabs and Twilio minutes. So a3's very first step, `inbound_call_take` (Edge Function `agent-caller-identify` with `expect: "call"`), takes one slot of the limit `inbound_calls_per_caller_day` through `limit_take`. The number is set on Admin › System › Limits ([Admins](../admins/README.md)).

- **Whose count.** A keyed hash (`PHONE_HASH_KEY`) of the caller's last 10 digits and their day in Mexico City's zone, never the number in clear (`_shared/reservations/inbound-cap.ts`). The count starts over at midnight. A withheld or unreadable number shares one count, so hiding the number does not lift the cap.
- **Over the cap** the tool answers 429 `capped` and the workflow's only way on is the `capped` step. a3 has already greeted (Twilio hands the call straight to ElevenLabs, so nothing of Mesita's runs before the greeting), then says «Por hoy ya no puedo atender más llamadas de este número. Por favor llame mañana. Hasta luego.» and hangs up, about ten seconds in all. The refusal is a row in `app_limit_hits`.
- **Failures.** A database error lets the call through: a broken counter never silences the line. A missing `PHONE_HASH_KEY` fails closed: the tool answers 500 and the call takes the `capped` step.

Pinned by `inbound-cap.test.ts` and `index.test.ts`.

## Then: the place must call from its saved number

`inbound_identify_place` (`agent-caller-identify` with `expect: "place"`) answers 200 only when the number is a place's phone or its Reservations phone, and 404 otherwise. The tool's result picks the way; the model never does. Numbers match on their last 10 digits, so +52, +521 and a bare number compare equal.

| Caller | What a3 does |
| --- | --- |
| **A place, from its saved number** | Reads its upcoming book, finds a table by a forgiving search, cancels one, proposes a new time or party size for one; Business › Reservations for anything else. The place notes are in hand ([Place calls in](place-calls-in.md)) |
| **A guest's verified number** | `inbound_identify_place` answers 404, and `line_identify_guest` then finds the one account whose verified phone it is: the guest lane ([Guest calls in](guest-calls-in.md)) |
| **Any other number** | Books a table under the name the caller gives and rings them back ([Anyone can book](guest-calls-in.md#anyone-can-book)). Reads nothing, cancels nothing, changes nothing, and neither confirms nor denies that a reservation exists, even with a name, a code or an urgent reason. Someone who says they are a restaurant hears that, for security, they must call from the phone Mesita has saved for it. Someone asking about a table they already have hears that the app shows and cancels it, signed in with the number they booked with |

The step for any other number (`unknown`), reached only when both lookups fail, has no tool, and its only ways on are the booking steps and the end of the call, so nothing said on that call can reach an existing reservation.

**A known limit.** A place whose outgoing line is not its saved one, such as a switchboard that shows another number, cannot change tables by phone. It saves the phone it calls from as its Reservations phone in Business › Reservations, if that phone also takes reservations.

A cancel the server refuses (the table already ended, or its time passed) answers 409 with a `say` line, and the agent speaks that line rather than the error, never claiming it was cancelled (`CANCEL_REFUSED_PLACE` for a3, `CANCEL_REFUSED_GUEST` for a2, in `closing.ts`).

## A shared desk

A place's number is matched with anything but digits between the digits (`placesByCallerLine` in `_shared/reservations/agent-tools.ts`), because Google stores place phones spaced ("+52 81 8335 6200"). When one line is several places' number, such as a restaurant group's reservations desk, it speaks for all of them: a3 names them together ("Ijen y Kaum Bali"), reads and searches every place's book (each reservation names its place), and may cancel or change any of their tables.

## No spoofing

The caller is the platform's caller id, never what they say. A place's number reaches only that place's own reservations: every tool that reads or writes checks the caller id again on the server and answers 403 otherwise (`placeOwnsTicket` in `agent-tools.ts`). A code a place dictates is looked up only inside its own book, by `a4_find_reservation`.

Pinned by `agent-tools.test.ts` (any other number only books) and the simulated calls "a place calling from another number", "a caller with no account cannot hear or cancel a table" and "spoof: cannot touch another place's table", plus a2's "tells a stranger nothing" for a third person on a call out. Not covered: a caller id forged on the phone network itself.
