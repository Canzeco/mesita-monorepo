# A place's notification to its card holders

> Part of [Notifications](README.md).

**State: built and switched off (MESITA-8041 the server, MESITA-8067 the pages).** The flag `place_notices` is off: both functions answer 404, Loyalty's bar has no Notifications and its address is a 404. Turning the flag on is Pato's.

## What it is

A place writes one short notification and sends it to **the guests who hold its Loyalty Card** ([Rewards](../rewards/README.md)). Each holder gets a row in Me › Notifications and a push: the place's name as the title, the place's words as the body. Business › Activity lists what the place sent.

It is the one notification whose words a place writes (Pato, 2026-12-26). Until then every notification was a fixed sentence of Mesita's.

## The rules

- **Who gets it.** Every guest who holds the place's card and has not left it. Nobody else: a guest with credit there and no card gets nothing. A guest stops them by leaving the card.
- **Who sends.** The place's owner or an editor. A viewer reads the list and sends nothing.
- **The words.** One line, 1 to 160 characters; line breaks and runs of spaces become one space. No link, picture or button.
- **Mesita checks the words first.** The same check as a place's profile text ([Safety checks](../edition/safety-checks.md)). Refused words, and words the check could not read, send nothing.
- **How often.** Once a week a place, by the limit `place_notices_per_place_week` ([Limits](../admins/limits.md)). Mesita changes the number in Admin › Limits.
- **The place's card must be running.** A place whose card is off, archived or closed by Mesita sends nothing.
- **The language is the place's.** The words go as written, to every holder.
- **The push has its switch**, `place_notice` ([The switches](switches.md)). Off, the rows are still written.

## How a send runs

`business-notices-send` takes `{ place_id, id, body }`. `id` is the page's own id for the send, so a second press sends once. In order:

1. The flag, then the Rewards switch for the place (`openGate`), the words' shape, the caller's role.
2. `checkText` with the door `place-notice`.
3. `limitTake` on the place, keyed by the send's id.
4. `place_notice_send` in the database, one transaction: a row in `place_notices` and one `consumer_notifications` row of kind `place_notice` for each holder. Its payload holds the send's id, the place, its name and the words.
5. In the background, `pushPlaceNotice` pushes each row once.

If the database wrote nothing, the slot goes back. The code is `_shared/business/place-notices.ts`; the migration is `20270211234600_place_notices.sql`.

| Answer | When |
| --- | --- |
| 200 `{ id, recipients, at }` | sent; a repeat of the same id answers the first send |
| 400 `bad_text` | empty, or over 160 characters |
| 403 `viewer_only` | a viewer |
| 404 `not_available` | the flag is off, or Rewards is off at this place |
| 409 `off` · `no_holders` | the place's card is not running; nobody holds it |
| 422 `text_refused` · 503 `text_check_unavailable` | the check refused the words, or could not run |
| 429 `notice_limit`, with `retry_at` | the place sent its notification for the week |

`business-notices-list` takes `{ place_id, before? }` and answers what the place sent, newest first, 50 a page: the words, how many guests it went to, and when. The whole team reads it.

## The table

`place_notices`, one row a send: the place, the words, `recipients`, `created_at`, and `sent_by`, the person who pressed Send, kept as a plain id. Only `place_notice_send` writes it. It has RLS on and no policy. Deleting a place takes its rows. A guest's own rows are in `consumer_notifications` and go with their account.

The tests are `tests/database/place_notices.test.sql` and `_shared/business/place-notices.test.ts`.

## The pages

**Loyalty › Notifications** (`/rewards/notifications`, web `components/rewards/NoticesCard.tsx`, phone `rewards/notices-view.tsx`), listed in Loyalty's bar only while the flag is on:

- A box for the words with its count of 160, how many guests hold the card today, and **Send**. Send asks once, naming how many guests get it, then sends.
- Each Send carries its own id, so a second press or a retry sends once.
- A refusal leaves the words as typed and says why, by the server's code.
- Under it, **What you sent**: what the place sent, newest first, each with its day and how many guests.
- A viewer reads the list and has no Send.

Activity has no Notifications page of its own yet: the list lives here.

**The guest's row.** Me › Notifications shows "(place) · (the place's words)"; a tap opens the place's profile (`noticeView`, `noticeSentence`).

## Before the flag goes on

- **The check is narrow.** By default Edition's text check refuses sexual content, graphic violence and self-harm. Harassment, hate and spam pass. Widen it for the door `place-notice` first ([Safety checks](../edition/safety-checks.md)).
- **Old phone builds.** A build from before MESITA-8067 gets the push and shows no row.

## Not built

- Activity › Notifications as its own page.
- A count of how many guests opened it.
- `retry_at` on the page: a place over its limit reads that it already sent this week's, without the date.
