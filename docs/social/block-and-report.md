# Block and report

A signed-in guest can block or report the member behind a Social event (MESITA-5990). The app holds no member id: it sends the event the person card was opened from (`place_id`, `kind`, `at`).

- **Where**: the foot of [the person card](person-card.md), Report then Block. A signed-out visitor sees neither, because both Edge Functions need a signed-in guest.
- **Block** (`consumer-person-block`) asks once ("Block"/"Cancel"), then goes back to the feed and reads it again. A failed or refused block says so in an alert and Block stays. The test guest's block is not stored. A block also hides the two guests' faces from each other in Home's likes preview ([Where the data lives](where-the-data-lives.md)).
- **Report** (`consumer-person-report`, `/social/report`) takes a reason (harassment, spam, inappropriate, something else) and an optional note; "something else" needs a note. A failed report says so and keeps the form.
