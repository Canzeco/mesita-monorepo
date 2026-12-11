# Making a code and reading earnings

Three Edge Functions serve the referrer directly: one makes a code, two list what the code earned and what was paid out. Like every partner function, each answers 404 `not_available` before any read, and without calling Stripe, while `genesis_partners` is off.

## `consumer-partner-code-create`

It takes `{}`; anything sent is ignored, because the code is drawn, never chosen. Any guest may call it. It makes them a referrer on the way (`ensurePartner`), and Stripe need not be started first. It inserts a drawn code with no lookup first. Only a 23505 (the drawn code is taken) draws again, up to 5 times (`CREATE_TRIES`), then it answers `busy`. A 23P01 is read again and never retried.

| Answer | HTTP | When |
| --- | --- | --- |
| `ok` | 200 | the code is stored; the answer carries it with its expiry |
| `has_active_code` | 409 | the referrer already has a live code, or one in its grace that renews (the answer carries it) |
| `no_profile` | 409 | the guest has no `consumers` row yet |
| `partner_deactivated` | 409 | the referrer left the program |
| `try_again` | 409 | the database still holds the last code live: "Your previous code is still ending. Try again in a minute" |
| `busy` | 503 | 5 drawn codes in a row were taken: "Couldn't make your code right now. Try again" |

Under a race the database is the last word. The unique `code` makes the loser draw again, and the one-live-code-per-referrer constraint answers `has_active_code`, so two creates at once leave one code.

**Accepted risk.** Making a code needs no Stripe identity check, so a second account could hand its own place the 10% discount. The commission still waits for a verified Stripe account.

## `consumer-partner-purchases-list`

The commissions on the referrer's codes, newest first. Each row has the date, the code, what was bought (`place_create`, `pro`, `max`, `upgrade`, `renewal`) with its plan, the place's public name, the amount paid, the commission (what the referrer keeps, after any take-back), `taken_back_cents`, `owed_back_cents` (still owed), `netted_cents`, the currency and the status. It never carries the payer's name or any owner data.

## `consumer-partner-payouts-list`

The transfers Mesita made to the referrer's account, newest first, each at what the transfer actually moved, plus `dashboard`: whether Stripe's Express dashboard can be opened. The one-time dashboard login link is made only when the button asks for it (`{ dashboard_link: true }`), never on a read.

## Shared rules of the two lists

Both read only this server's Stripe mode and say `test_mode`. A guest with no `partners` row answers 403 `not_partner`. A referrer who left still reads both lists. The reads are `_shared/partners/reads.ts`.
