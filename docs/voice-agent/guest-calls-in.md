# Guest calls in

**Not shown to guests today** (Pato, 2026-12-17, MESITA-7217): no screen of the app or mesita.ai shows the number (`MESITA_LINE_OPEN` in `lib/memo-open.ts`). The line still answers whoever calls it, places included.

**It books no tables now** (MESITA-7235). A phone booking's answer came as a call back, and Mesita calls no guest ([Calls to guests](../../future/guest-calls.md)). `line_find_place` and `line_book_table` answer one sentence, that tables are asked for in the app. A guest still hears and cancels their own tables. The booking sections below describe what returns with `guestCalls.open`.

Mesita Line is Mesita's one phone number working three ways: **Inbound from Any** (a3) answers whoever calls, **Outbound to Place** (a1) rings the place, and **Outbound to Guest** (a2) rings the guest. All three use +1 628 296 0710. This page covers the guest's side of Inbound from Any: who counts as a guest, what a guest and anyone else can do by phone, and what happens after a table is asked for. The place's side is [Place calls in](place-calls-in.md).

## Who is a guest

After the daily cap and the place lookup ([Who is calling](who-is-calling.md)), a number that is no place's is looked up among the guests with `line_identify_guest` (`agent-caller-identify` with `expect: "guest"`). It answers 200 only when the number is the **verified** phone of **exactly one** live account: the account's saved phone (`consumers.phone`) is the same number the guest proved by SMS at sign-in. Numbers compare on their last 10 digits.

| Caller | What Inbound from Any does |
| --- | --- |
| **The verified number of one account** | Greets by first name; books a table, reads the guest's live tables, cancels one |
| **Any other number**, or one on two or more accounts (a shared line is nobody) | Books a table under the first and last name the caller gives ([Anyone can book](#anyone-can-book)). Reads, cancels and changes nothing: the app does that |
| **A hidden number, or one in a country Mesita does not ring** | Cannot book, because nobody could be called back; the caller hears why and that the app books too |

The guest is the caller id, never what the caller says, and every guest tool re-derives the guest from it on the server (`_shared/reservations/guest-line.ts`). Not covered: a caller id forged on the phone network itself.

## Booking a table

1. The guest says where, which day, what time and how many. The agent asks only for what is missing, one thing at a time. The table goes under the account's first and last name unless the guest names someone else.
2. `line_find_place` (`agent-guest-place-find`) finds the place by Memo's own name search ([Chat agent](../chat-agent/README.md)): at most 3 matches, and for the first one that takes tables, the day and hour read at the place. A 24-hour time is exact; a spoken hour like "a las 8" is the a.m. or p.m. one the place is open for, and when both fit the agent asks which. A past day, a day more than a month out, or an hour the place takes no tables gets a fixed question back (`slot_problem.say`), never a guess.
3. The agent reads the table back once, as a question («¿Le pido mesa en Gran Central, el viernes 18 de diciembre a las 8:00 p.m., para cuatro, a nombre de Ana López?»), and waits.
4. Only a yes said after that read-back reaches `line_book_table` (`agent-guest-reservation-create`). The answer is heard in a `wait_for_user` step, the same structural wait as the place lane, so the agent's own turn can never fire the booking (`index.test.ts`).
5. The booking goes through the app's own door, `createReservation`: the monthly and daily caps, the place's hours and Reservations switch, one live table per place, and the test guest's limit all apply. A retried tool call replays its ticket, because the request id comes from the conversation, the place and the time. A refusal answers a `say` line the agent speaks as is.
6. The agent says Mesita is calling the place and will call back with the answer, and that it also shows in the app. It never says the table is confirmed.

Two place searches per call at most: the second runs in its own step, which cannot search again.

## Anyone can book

A caller with no Mesita account books in the same steps, caps and waits as a guest (MESITA-7191). What differs:

- **The name.** The agent asks for a first and a last name; `line_book_table` refuses without both.
- **The owner.** A reservation needs one, so the first booking makes an account for the number (`_shared/consumers/line-account.ts`): a `consumers` row with `line_phone`, one per number, whose Auth user has no phone. It is never Verified and nobody can sign in to it. The caps count on it, so they bound one number.
- **The number is not proved.** A caller id can be faked, so a person could be booked a table they never asked for. The place is rung first, then the caller, as for every phone booking; on that call they confirm or cancel, and «yo no la pedí» cancels. On a later call from the number nothing is read or cancelled.
- **Where it may ring.** Only the countries a sign-in code is texted to ([Code limits](../sign-in/code-limits.md)), so a faked number never makes Mesita dial a premium line.
- **The tables become theirs.** When a person proves the number by SMS, at sign-in or on the Phone page, the next profile read moves those tables to their account and deletes the line's (`consumer_line_claim`).

## After the call

A phone booking asks for the answer by phone (`consumer_notify` and `confirm_notify` are `call`). So the same number then works its other two ways: Outbound to Place rings the place now, as for any booking ([A reservation's calls](reservation-calls.md)), and Outbound to Guest rings the guest back with what the place said. The answer also lands in Me › Notifications, as for every booking.

## Reading and cancelling

- **Their tables:** the identify step brings the guest's live tables (pending or confirmed, from two hours ago on, soonest first). The agent reads them on request, with the place, day, time, party and phase.
- **Cancel:** the agent asks once which one, by place, day and time, and waits. Only a yes after that question reaches `line_guest_cancel` (`agent-guest-reservation-cancel`), which goes through the guest's cancel door (`cancelAsGuest`). A confirmed table, or one the place is holding offered times for, owes the place a notice, which Outbound to Place gives. Another account's table reads as not found. A refused cancel speaks its `say` line.

## Not yet

The app's extension code that ties a call to an account, telling apart the people on a shared number, and restaurants not on Mesita are each their own issue under MESITA-7161.

Pinned by `guest-line.test.ts` (who is a guest, how an hour is read, one request per call), `index.test.ts` (the waits and the two searches) and the simulated calls "line: a guest books a table by phone", "line: a caller with no account books a table", "line: a no to the read-back books nothing", "line: a guest cancels their own table" and "a caller with no account cannot hear or cancel a table"; `line-account.test.ts` and the pgTAP `consumer_line_claim` pin who may be rung back and whose tables move.
