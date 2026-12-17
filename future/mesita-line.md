# Mesita Line, the universal booker

**State: built, switched off.** No screen shows the number (`MESITA_LINE_OPEN`). The line still answers whoever calls it, because restaurants use it every day. Since 2026-12-17 it books no tables for guests, because its answer came as a call back and [Mesita calls no guest](guest-calls.md).

It is first on the list of what comes after the MVP. It has had other names: Memo Universal Line, Mesita Universal Booker. The code and the Docs call it **Mesita Line**.

## What it is

**One phone number anyone can call to book a table.** No app, no account, no download. You call +1 628 296 0710 and an AI voice agent answers. You tell it where, when, how many and a name. It reads the booking back. You say yes, and Mesita calls the restaurant, asks for the table and calls you back with the answer.

The whole idea is bigger than what is built: **any restaurant, even one that is not on Mesita.** Today it books only at places already on Mesita.

## How it works when it is on

### Anyone who calls

1. Says the place, the day, the hour, how many people and a first and last name.
2. The agent looks the place up, and checks that it takes tables at that hour.
3. It reads the booking back as one question. Only a yes said after that books it.
4. It says that Mesita is calling the place and will call back. It never says the table is confirmed.
5. Mesita rings the restaurant, and then rings the caller with the answer.

### A guest with an account

When the call comes from the number they proved on their account, the agent greets them by name. It can also read their reservations and cancel one. Nobody else can hear or cancel anything.

### Someone with no account

They can only book. Mesita makes a quiet account for that number, so the limits apply to it. If the person later signs up and proves the number, those tables move to their account.

### The restaurant

It calls the same number, from the phone Mesita has for it, to find, change or cancel a table. **This half is live and stays on.**

## What exists today

Three agents on ElevenLabs, dialled through Twilio, all on the one number:

| Agent | What it does | Now |
| --- | --- | --- |
| Outbound to Place (a1) | Calls the restaurant to book, move or cancel | Live, the heart of every reservation |
| Inbound from Any (a3) | Answers the number: places, guests, anyone | Live for places; a guest can hear and cancel their tables, not book |
| Outbound to Guest (a2) | Calls the guest with the answer or a reminder | Switched off |

- **The switch:** `MESITA_LINE_OPEN` in `lib/memo-open.ts`, one copy in the phone app (`apps/mobile/shared/src/`) and one in `apps/web-landing/src/`. True brings the number back above Home's cards, on Discover and on the website's Consumers page.
- **The guest's functions:** `agent-caller-identify`, `agent-guest-place-find`, `agent-guest-reservation-create` and `agent-guest-reservation-cancel`.
- **Accounts by number:** `_shared/consumers/line-account.ts`, the column `consumers.line_phone`, and `consumer_line_claim`, which moves the tables to the real account.
- **The tests:** simulated calls for booking, refusing, cancelling, and a stranger who asks for someone's tables.

The mechanics are in [Guest calls in](../docs/voice-agent/guest-calls-in.md) and the rest of [Voice agent](../docs/voice-agent/README.md).

## Why it waits

**Pato tested it and it was too slow** (2026-12-17). A person waits through the questions, the search and the read-back, and then waits again for the call back. The app does the same with a few taps. A guest who finds the line slow once does not call again.

For the MVP the two agents that matter are the ones that talk to places. Calls to guests were turned off too, the same day.

## What is missing

1. **Speed.** Fewer seconds between what the person says and the answer, and fewer questions.
2. **Any restaurant.** To book at a place that is not on Mesita, the agent has to find it, find its real phone number, know its hours, and call someone who has never heard of Mesita. Reservations, limits and tickets are all tied to a place on Mesita today.
3. **Telling people apart on a shared phone.** A number on two accounts counts as nobody's.
4. **An extension code** shown in the app, to tie a call to an account when the call comes from another phone.

The last three are separate issues under MESITA-7161.

## Risks to keep in mind

- **The number that calls can be faked.** So a person could be booked a table they never asked for. Mesita rings them back, and "I did not ask for it" cancels. It only rings countries it also sends sign-in codes to.
- **Every booking costs two or three calls.** The limits per number bound it, and there is a daily limit on calls in.
- **A restaurant that is not on Mesita did not agree to be called by it.** Calling must stay polite, rare and easy to stop.

## When to bring it back

When a test call feels as quick as talking to a good host. **Suggestion:** time ten real calls, from hello to the yes, before and after each change, and open it when Pato would choose it over the app.

## Steps to bring it back

1. Measure where the seconds go: hearing, thinking, searching, speaking.
2. Shorten it. Then test with real phones, in Spanish and in English.
3. Bring back [calls to guests](guest-calls.md), or another way to answer a caller with no app. Then set `MESITA_LINE_OPEN` to true in both files. Ship a new build of the app; the website changes on merge.
4. Watch the first week: how many call, how many book, how many hang up and where.
5. Then, as its own project, any restaurant. Design first how a place that is not on Mesita is found, called and shown on the guest's ticket.

## Open questions

- How fast is fast enough?
- A Mexican number? Today it is a number in the United States, which may cost a guest in Mexico to call and look strange.
- For a restaurant that is not on Mesita: does Mesita add the place, or keep only the booking?
- Should the answer come back by call, by text message or on WhatsApp? Today only the call and the app exist.
- One name for it. "Universal" was the idea's name; the Docs say Mesita Line.

## Where the detail lives

[Voice agent](../docs/voice-agent/README.md) · [Guest calls in](../docs/voice-agent/guest-calls-in.md) · [Place calls in](../docs/voice-agent/place-calls-in.md) · [Reservations](../docs/reservations/README.md).
