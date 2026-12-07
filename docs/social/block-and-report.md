# Block and report

A signed-in guest can block or report the member behind a Social event, on the phone and on the web (MESITA-5990). Neither app holds a member id: both send the event the person card was opened from (`place_id`, `kind`, `at`).

- **Where**: the phone's person screen, and on the web the person page (`/home/social/person`), under the card (`PersonSafety.tsx`). The web opens each in place under the card, never a dialog. A signed-out visitor sees neither, because both Edge Functions need a signed-in guest.
- **Block** (`consumer-person-block`) asks once, then goes back to the feed. A failed or refused block says so (web: a line under the buttons; phone: an alert) and the Block action stays.
- **Report** (`consumer-person-report`) takes a reason (harassment, spam, inappropriate, something else) and an optional note; "something else" needs a note. A failed report says so and keeps the form.
- **The phone's feed** sends `shown`, the number of rows it already holds, so the Latest events cap (`latestEvents`) ends it like the web's. It draws with FlashList, a re-read the guest asks for starts again from the first page, and the error state shows only when there is no list.
