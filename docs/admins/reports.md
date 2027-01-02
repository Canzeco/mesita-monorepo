# Reports

A **report** is something a person tells Mesita: a place closed or is wrong on Mesita, a place refused credits, a guest behaved badly, plain feedback, or a message from mesita.ai's Contact form. Every report, from a guest, a place or a visitor, is one row in one table and arrives on one page, **Reports** (`/reports`, under Revisions), a plain list with nothing to press (Pato, 2026-12-18, MESITA-7449: "there is no open or resolved"). A report changes nothing by itself: it hides no place, blocks no guest and moves no money.

## The seven categories

| Category | Who sends it | From where | Function |
|---|---|---|---|
| `place_closed` | a guest | **Report** › Closed for good, a place's More ([Finding out a place closed](../closure/finding-out.md)) | `consumer-place-report` |
| `place_problem` | a guest | **Report** › Wrong information, Wrong photos or Something else, a place's More ([The place screen](../mobile-app/place-screen.md)) | `consumer-place-report` |
| `credits_not_accepted` | a guest | **The place didn't take my credits**, under a closed visit or a paid voucher in Tickets (`/tickets/report`) | `consumer-report-send` |
| `person_reported` | a guest | Report on a person in Social, until it was removed ([Social](../future/social.md)); old ones stay, no new one can be sent | none now |
| `guest_reported_by_business` | an owner, editor or Mesita staff | **Report guest**, on one guest's card on Customers in Mesita Business, web and phone ([Monitor](../business-app/monitor.md)) | `business-guest-report` |
| `feedback` | a guest | **Feedback** on Me (`/me/feedback`, [Me](../consumers/me.md)) | `consumer-report-send` |
| `contact` | a visitor with no account | **Contact** on mesita.ai's top bar ([The frame](../guest-web/frame.md)) | `consumer-contact-send` |
| `investor` | a visitor with no account | the form on mesita.ai/mesita, For Investors, shown as **Investors** (MESITA-7547; [For Investors](../guest-web/investors.md)) | `consumer-contact-send` with `topic: "investor"` |

## The table

`reports` holds the category; who sent it (`sender` `guest` with `consumer_id`, or `business` with `member_id`, the sign-in account, or `visitor` with `contact_email` and an optional `contact_name`, which only a contact or investor message has); what it is about (`place_id`, `reported_id`, and `ticket_type` with `ticket_id`); `reason` (what a reported person did, or what is wrong with a place); `note` (1–1,000 characters); `created_at`; and staff's answer: `resolved_at`, `resolved_by`, `resolution_note`, and `resolution` (`closed` or `still_open`), which only a closed place's report has. Only a closed place's report is answered, on Closures; the rest keep `resolved_at` empty. Only Edge Functions reach the table. Checks hold each category to what it needs: feedback and a guest report always carry a note, a refused credit always names a place, a place problem always says which, and Something else always carries a note.

- **Sent once.** One guest has one report per person and reason, and one that a place closed until Closures answers it. Sending it again answers ok and adds nothing. The other categories store every send.
- **20 an hour.** One person sends at most 20 reports an hour, every category together: `too_many_reports` (429).
- **The test guest's** reports answer ok and are not stored.
- **A closed account** takes the reports it sent with it; reports about it, and a place's reports, stay ([Closing an account](../consumers/closing-an-account.md)).

A guest's `place_closed` or `credits_not_accepted` report also asks the database whether the place just reached the threshold, and tells its owner once when the flag `place_signal_notice` is on ([Signals](../closure/signals.md#telling-the-owner)); a failure there never fails the report.

`_shared/reports/reports.ts` is the one writer, except for the SQL `admin_close_place`, which answers a place's open closed reports when staff close it.

## Sending from a guest

`consumer-place-report` takes `{ place_id, problem, note? }`, where `problem` is `closed`, `wrong_info`, `wrong_photos` or `other`; without one it is `closed`, which app builds before MESITA-7392 send. `other` needs a note (`note_required`). It refuses as below.

`consumer-report-send`, signed-in guests only, answers `{ ok: true }`:

- **Credits not accepted:** `{ category: "credits_not_accepted", ticket_type, ticket_id, note? }`, where `ticket_type` is `visit` (the id is the visit's `tab_id`) or `voucher` (its `purchase_id`). The ticket must be the guest's own, and its place is the report's. Without a ticket, send `place_id` instead.
- **Feedback:** `{ category: "feedback", note }`.
- **Refusals:** `bad_request` (400: an unknown category, or no ticket and no place), `note_required` (400: feedback with no words), `note` (400: over 1,000 characters), `not_found` (404: not this guest's ticket, or no such place), `too_many_reports` (429).

## Sending from mesita.ai

`consumer-contact-send` takes `{ email, message, name? }` from anyone, with no session read (MESITA-7445). It refuses `email` (400: not an address), `message` (400: empty or over 1,000 characters), `name` (400: over 120 characters), `address_unknown` (400: the caller's address is not known, so nothing gets in uncounted) and `limit` (429 with `retry_at`: past `contact_messages_per_caller_hour`, 5 an hour per address, [Limits](limits.md)). The message is the report's `note`. With `topic: "investor"` (any other topic is 400 `topic`) the report's category is `investor`, and an optional `firm` (400 `firm` over 120 characters) becomes the note's first line, `Firm: …`, before the message (MESITA-7547).

## Sending from a place

`business-guest-report` takes `{ place_id, customer, note }`. `customer` is the key the place sees on Customers, and the SQL function `place_customer_id` turns it into the guest, so the guest's id never leaves the server. The note is required (`note_required`). A viewer gets `viewer_only` (403); someone who does not run the place, or a key that is not one of its guests, gets `not_found` (404). A guest who is not Public and only liked the place is not one of its guests ([Views](../business-app/views.md#a-private-member)).

## The page

Reports is one list of every report, newest first, 50 a page with **Older** (`admin-reports-list`, the SQL `admin_reports` with no status). No filters, no states, no buttons and no badge on the rail.

One table, the standard one: Type (Place closed, Place problem, Credits not accepted, Consumer reported, Feedback or Contact), Reported by, Contact (their WhatsApp, or a visitor's email), About (the consumer or the place, linked), Note (the reason, then the note) and Date. A consumer reported by a place and one reported by another consumer are the same type. A message from `deploy-test@mesita.ai`, the address an agent checks a deploy with, never shows.

`resolved_at` still exists for two things: [Closures](credit-lines-and-people.md#the-closures-tab) answers a place's closed reports with **Still open** or by closing it, and [Signals](credit-lines-and-people.md#the-signals-tab) answers its closed or credits-not-accepted reports with **Dismiss reports** and a note. Answered reports leave those lists. They stay in this list.
