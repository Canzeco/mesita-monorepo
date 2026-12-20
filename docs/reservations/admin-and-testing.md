# Admin and testing

How an operator watches reservations, sets their policy, and tests the whole flow without ringing a real place. Two admin pages cover it: **Admin › Tickets › Reservations**, a read-only record of every ticket and its calls, and **Admin › Settings › Reservations**, the policy (testing, retries, the kill switch, call cost). Failures that need a human show on Admin › Issues › Needs attention. The admin console as a whole: [Admins](../admins/README.md).

## Admin › Tickets › Reservations

`/tickets?tab=reservations` (`ReservationsTable.tsx` in `apps/web-admin/src/app/(app)/tickets/`; `/manage-reservations` forwards, reading `admin-reservations-list`, built by `_shared/admin/reservations-list.ts`): every reservation ticket in one read-only table, newest first, 500 a page (`ROW_CAP`), Load older for the rest, no search and no filter. Columns: place (opens it in the Business app), when it was asked, guest, the time booked (the place's wall clock), party and status (the catalog chip, plus a **Test** chip on test tickets, which are shown, never hidden).

**Open** shows the ticket's reference, member number and notes, then its calls by kind: booking and notice. Each shows its state and its own last note, then one row per call placed: when it started and ended (place time; UTC, labelled, when the place has no usable zone), how long it lasted, its result, the outcome and ElevenLabs' summary of the transcript. Nothing on this page changes a ticket.

## Admin › Settings › Reservations

`/reservations-config` (`apps/web-admin/src/app/(app)/reservations-config/`), stored in `app_config.reservations_config` and read by the calling functions through `_shared/reservations/reservations-config.ts`. Anything missing or malformed reads as the safe default: test mode on, ringing the test number, never a real place. The cards, in order:

- **Calls**: **Stop all calls** (`limits.killSwitch`, [Always moves](always-moves.md)), **Who Mesita calls** (below) and the test number. A stop saves before anything else on the page, as the stored settings with only the switch changed, so a wrong number elsewhere never holds it back. Turning it off again asks first, because every call that waited goes out within a minute.
- **Tries**: **Calls per reservation** (3 when the place was closed at the first call; an open one gets one fewer), **Minutes between calls** (15), **Give up, minutes before the table** (120) and **Longest call** (5 minutes, `retry.maxCallMinutes`; a call a place makes to Mesita always ends at 5). All are live, within fixed bounds: [The retry protocol](../voice-agent/retry-protocol.md). Every call also ends after 30 seconds of silence (fixed in code, `reservationist/settings.ts`).
- **Limits**: three rows. The reservations a guest makes a month and the calls one phone number makes to Mesita's line a day, each a number and a switch on `app_limits` (`reservations_per_guest_month`, `inbound_calls_per_caller_day`; Settings › Limits does not list them, MESITA-7452), and the calls to one place a day (`limits.placeCallsPerPlacePerDay`, 1–1000, always on).
- What the page does not ask (Pato, 2026-12-18, MESITA-7452: "think if you are asking the right params"): the minutes after opening a closed place is called again (`retry.afterOpeningMinutes`, carried on every save and printed in the FAQs), and the rules the code fixes because the phone app holds its own copy of them: 10 people, a month ahead, the last table an hour before closing, none from 00:00 to 06:00.
- **Call cost**, on Analysis › Cost since MESITA-7364 (`admin-call-cost-get`, `_shared/reservations/call-cost.ts` and `call-cost-math.ts`): what ElevenLabs charges for the reservation agents' calls over the last 30 days. Pesos first (per minute, per call, the 30-day spend), dollars as the hint, plus credits left this period (with auto top-up off, ElevenLabs stops calls there), calls, and credits per minute. Dollars per credit come from the next invoice divided by the credit limit, else the plan's list price. Pesos use Mesita's stored USD→MXN rate; without one the card reads in dollars. Twilio's phone line is billed apart and is not included.
- **FAQs** about the page.

## Who the agent calls: testing

Testers use their own phones, so their numbers never sit in the console. **Who Mesita calls** (`reservations_config.testCall`) has three modes:

1. **Test number** (`enabled: true, target: "number"`): every call to a place rings the one test number typed under it.
2. **Guest's phone** (`enabled: true, target: "guest"`): every call to a place rings the phone of the guest who booked, so each tester plays the restaurant on their own phone. It is the account's phone (the one they signed in with): Reserve asks for none. An account with no phone rings the saved test number instead, so a test always rings someone; only with neither does the booking end with no call, and its ticket says so.
3. **The place** (`enabled: false`): the place's real number.

In both test modes the Reserve page adds its yellow Test step and Sent says Mesita calls a test phone, not the place ([The Reserve page](reserve-page.md)). An absent `target` reads as the test number. A ticket keeps the number its first call dialled (`place_phone`), so changing the mode never moves a ticket already in progress. Guest phones are stored as bare digits and the dialler adds the "+" (`dialable`).

Every booking made while test mode is on is stored `is_test = true`: it stays out of the guest's monthly cap, the calendar feed and the plan's counts, and wears the Test chip here ([The monthly cap and cancels](reservation-cap.md)). Only the limit's own switch on Admin › Settings › Reservations lifts the cap; a posted `unlimitedReservations` value is accepted on save and dropped. Mesita's own test guest account (used by store reviewers and end-to-end runs) can book only at places marked as test places.

## Where the work runs

Supabase alone, plus the ElevenLabs post-call webhook: the same shape as the Enricher (claim the work, do it outside, one door back in), but the calls do not run on Render. The pieces:

- `consumer-reservation-*` and `consumer-reservations-list`: the guest's doors.
- `internal-reservation-call-place`: the call engine that places a1's booking and notice calls.
- `cron-reservations-retry`: the minute cron that wakes parked calls and heals stuck ones ([Always moves](always-moves.md)).
- `webhook-elevenlabs-post-call`: applies a finished call's result and writes [place notes](place-notes.md).
- `agent-*` functions: the tools the voice agents call during a conversation.
- `admin-reservations-list`, `admin-call-cost-get`: the admin pages above.

The agents' prompts, tools, tests and how they are deployed: [Voice agent](../voice-agent/README.md).
