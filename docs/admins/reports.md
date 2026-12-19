# Reports

A **report** is something a person tells Mesita that someone has to answer: a place closed or is wrong on Mesita, a place refused credits, a guest behaved badly, plain feedback, or a message from mesita.ai's Contact form. Every report, from a guest, a place or a visitor, is one row in one table and arrives on one page, **Reports** (`/reports`, People group). Reports are not logs: each one waits until a super admin resolves it with a note. A report changes nothing by itself: it hides no place, blocks no guest and moves no money.

## The seven categories

| Category | Who sends it | From where | Function |
|---|---|---|---|
| `place_closed` | a guest | **Report** › Closed for good, a place's three dots ([Finding out a place closed](../closure/finding-out.md)) | `consumer-place-report` |
| `place_problem` | a guest | **Report** › Wrong information, Wrong photos or Something else, a place's three dots ([The place screen](../mobile-app/place-screen.md)) | `consumer-place-report` |
| `credits_not_accepted` | a guest | **The place didn't take my credits**, under a closed visit or a paid voucher in Tickets (`/tickets/report`) | `consumer-report-send` |
| `person_reported` | a guest | Report on a person in Social ([Block and report](../social/block-and-report.md)) | `consumer-person-report` |
| `guest_reported_by_business` | an owner, editor or Mesita staff | **Report guest**, on one guest's card on Customers in Mesita Business, web and phone ([Monitor](../business-app/monitor.md)) | `business-guest-report` |
| `feedback` | a guest | **Feedback** on Me (`/me/feedback`, [Me](../consumers/me.md)) | `consumer-report-send` |
| `contact` | a visitor with no account | **Contact** on mesita.ai's top bar ([The frame](../guest-web/frame.md)) | `consumer-contact-send` |

## The table

`reports` holds the category; who sent it (`sender` `guest` with `consumer_id`, or `business` with `member_id`, the sign-in account, or `visitor` with `contact_email` and an optional `contact_name`, which only a contact message has); what it is about (`place_id`, `reported_id`, and `ticket_type` with `ticket_id`); `reason` (what a reported person did, or what is wrong with a place); `note` (1–1,000 characters); `created_at`; and staff's answer: `resolved_at`, `resolved_by`, `resolution_note`, and `resolution` (`closed` or `still_open`), which only a closed place's report has. A report with no `resolved_at` is **open**; there is no status column. Only Edge Functions reach the table. Checks hold each category to what it needs: feedback and a guest report always carry a note, a refused credit always names a place, a place problem always says which, and Something else always carries a note.

- **Sent once while open.** One guest has one open report that a place closed, and one per person and reason. Sending it again answers ok and adds nothing; once resolved, it can be sent again. The other categories store every send.
- **20 an hour.** One person sends at most 20 reports an hour, every category together: `too_many_reports` (429).
- **The test guest's** reports answer ok and are not stored.
- **A closed account** takes the reports it sent with it; reports about it, and a place's reports, stay ([Closing an account](../consumers/closing-an-account.md)).

`_shared/reports/reports.ts` is the one writer, except for the SQL `admin_close_place`, which answers a place's open closed reports when staff close it.

## Sending from a guest

`consumer-place-report` takes `{ place_id, problem, note? }`, where `problem` is `closed`, `wrong_info`, `wrong_photos` or `other`; without one it is `closed`, which app builds before MESITA-7392 send. `other` needs a note (`note_required`). It refuses as below.

`consumer-report-send`, signed-in guests only, answers `{ ok: true }`:

- **Credits not accepted:** `{ category: "credits_not_accepted", ticket_type, ticket_id, note? }`, where `ticket_type` is `visit` (the id is the visit's `tab_id`) or `voucher` (its `purchase_id`). The ticket must be the guest's own, and its place is the report's. Without a ticket, send `place_id` instead.
- **Feedback:** `{ category: "feedback", note }`.
- **Refusals:** `bad_request` (400: an unknown category, or no ticket and no place), `note_required` (400: feedback with no words), `note` (400: over 1,000 characters), `not_found` (404: not this guest's ticket, or no such place), `too_many_reports` (429).

## Sending from mesita.ai

`consumer-contact-send` takes `{ email, message, name? }` from anyone, with no session read (MESITA-7445). It refuses `email` (400: not an address), `message` (400: empty or over 1,000 characters), `name` (400: over 120 characters), `address_unknown` (400: the caller's address is not known, so nothing gets in uncounted) and `limit` (429 with `retry_at`: past `contact_messages_per_caller_hour`, 5 an hour per address, [Limits](limits.md)). The message is the report's `note`.

## Sending from a place

`business-guest-report` takes `{ place_id, customer, note }`. `customer` is the key the place sees on Customers, and the SQL function `place_customer_id` turns it into the guest, so the guest's id never leaves the server. The note is required (`note_required`). A viewer gets `viewer_only` (403); someone who does not run the place, or a key that is not one of its guests, gets `not_found` (404).

## The page

Reports opens on every open report, newest first, 50 a page with **Older**. Two rows of choices filter it: Open or Resolved, then All or one category, each with how many are open. `admin-reports-list` counts them from the rows on every read; no count is stored. The rail row carries the same total (capped at "9+", or "?" when it can't be read) from `/api/reports-badge`.

Each row shows the category, the reason and date, the place (a link to its Admin tab in Mesita Business), the guest it is about, the note, and who sent it. A person with a phone has a **WhatsApp** link; a visitor's Contact message shows their name and their email as a link that opens a reply. A visit or voucher opens at the place's own list in Mesita Business.

**Resolve** asks for a note of up to 500 characters and calls `admin-report-resolve`: the report leaves the open list and shows under Resolved with who answered, when and how. Someone who got there first answers `already_resolved` (409). A closed place's report reads **Still open** instead, and answers every open closed report of that place at once, as [Closures](credit-lines-and-people.md#the-closures-tab) does; **Close the place** beside it opens Closures. Both pages read the same rows, so an answer on one is gone from the other.
