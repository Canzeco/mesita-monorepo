# Block and report

A signed-in guest can **report** the member behind any Social event, with the flag at the top of [the person card](person-card.md); it never shows to a signed-out visitor. **Block has no button in the app** (Pato, 2026-12-16, MESITA-7140): its function and its effect stay on the server. Because the app never holds a member id, both send the event the card was opened from (`place_id`, `kind`, `at`), and the server works out who that is (`subjectOf`, `_shared/social/social-subject.ts`): a view is matched in `place_events`, a like in `place_activity` (never a quiet one), by place and exact time, and if two members share the instant the lowest id wins, so the same row always names the same person.

## Block

- **Effect, both ways:** a block hides each of the two members from the other. The feed and a place's Social tab drop the other member's events (never [a private like](privacy-levels.md#a-private-like), which names nobody), the person card answers with no person, and Home's likes preview never shows the other as a face ([The likes preview on place cards](likes-preview-on-home.md)). A failed read of blocks fails the read rather than showing someone who should be hidden.
- **Stored:** one row in `social_blocks` (`consumer_id` blocked `blocked_id`); blocking the same member again changes nothing. Blocking yourself is refused (400). There is no unblock in the app.
- **Function:** `consumer-person-block`. Readers use `readBlockedMembers` and `isBlockedBetween` in `_shared/social/social-blocks.ts`.

## Report

- **Flow:** the report page (`/social/report`, `features/social/screens/report-screen.tsx`) offers four reasons — harassment, spam, inappropriate, something else — and an optional note of up to 500 characters. "Something else" needs a note. **Send** shows a thank-you with **Done**. A failed report says so and keeps the form.
- **Refusals:** an unknown reason (400 `reason`), "something else" with no note (400 `note_required`), a note over 500 characters (400 `note`), reporting yourself (400 `yourself`), and more than 20 reports of any kind in an hour by one guest (429 `too_many_reports`).
- **One per reason:** the same guest reporting the same member for the same reason again is kept as one report while it is open; the second send still answers ok. Once staff resolve it, it can be sent again.
- **Stored:** a `person_reported` row in `reports`, the one table of every report (reporter, reported member, reason, note). Staff read it, with both people's phones, on Admin › [Reports](../admins/reports.md). Reporting does not hide anyone; only a block does.
- **Function:** `consumer-person-report`.

## Both

- If no event matches the place, kind and time, both answer 404. A bad `place_id`, `kind` or `at` is 400, and a failed lookup 500.
- The test guest's blocks and reports answer ok and are not stored.
- Both tables are reachable only by Edge Functions.
