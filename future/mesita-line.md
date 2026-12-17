# Mesita Line, the universal booker

**State: built, then removed** (Pato, 2026-12-17: "the universal is gone. It was deprecated" … "remove it. its zombie now"; MESITA-7292). The guest lane, the accounts it made and the number rows in the app and on mesita.ai are deleted, and git still has all of it. The number itself stays: restaurants call it every day, and a3, now Inbound from Place, answers them as before.

It has had other names: Memo Universal Line, Mesita Universal Booker. The code and the Docs call it **Mesita Line**.

## What it is

**One phone number anyone can call to book a table.** No app, no account, no download. You call +1 628 296 0710 and an AI voice agent answers. You tell it where, when, how many and a name. It reads the booking back. You say yes, and Mesita calls the restaurant, asks for the table and calls you back with the answer.

The whole idea is bigger than what is built: **any restaurant, even one that is not on Mesita.** It booked only at places already on Mesita.

## How it worked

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

## What was removed

What stays on the one number is Outbound to Place (a1), the heart of every reservation, and Inbound from Place (a3) ([Voice agent](../docs/voice-agent/README.md)). Removed in MESITA-7292, all in git before that merge:

- **a3's guest lane:** the steps for a guest or any other caller in `reservationist/a3.ts`, the tools `line_identify_guest`, `line_find_place`, `line_book_table` and `line_guest_cancel`, `_shared/reservations/guest-line.ts`, and `expect: "guest"` in `agent-caller-identify`.
- **The guest's functions:** `agent-guest-place-find`, `agent-guest-reservation-create` and `agent-guest-reservation-cancel`.
- **Accounts by number:** `_shared/consumers/line-account.ts`, and the claim at sign-in. MESITA-7293 drops the column `consumers.line_phone` and `consumer_line_claim`.
- **The number rows:** `MESITA_LINE_OPEN`, `lib/mesita-line.ts`, Home's `line-row.tsx` in the phone app, and Discover's `LineRow.tsx` and the Consumers page's universal phone on mesita.ai.
- **The tests:** the "line: …" simulated calls. The doc was `docs/voice-agent/guest-calls-in.md`.

[Calls to guests](guest-calls.md) (a2) were removed the same way (MESITA-7294).

## Why it went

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
3. Bring back the guest lane and the number rows from git, and [calls to guests](guest-calls.md) or another way to answer a caller with no app. Ship a new build of the app; the website changes on merge.
4. Watch the first week: how many call, how many book, how many hang up and where.
5. Then, as its own project, any restaurant. Design first how a place that is not on Mesita is found, called and shown on the guest's ticket.

## Open questions

- How fast is fast enough?
- A Mexican number? Today it is a number in the United States, which may cost a guest in Mexico to call and look strange.
- For a restaurant that is not on Mesita: does Mesita add the place, or keep only the booking?
- Should the answer come back by call, by text message or on WhatsApp? Only the call and the app existed.
- One name for it. "Universal" was the idea's name; the Docs say Mesita Line.

## Where the detail lives

[Voice agent](../docs/voice-agent/README.md) · [Place calls in](../docs/voice-agent/place-calls-in.md) · [Reservations](../docs/reservations/README.md).
