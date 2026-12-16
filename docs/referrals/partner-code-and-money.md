# Making a code and reading earnings

Three Edge Functions serve the referrer directly: one makes a code, two list what the code earned and what was paid out. Like every partner function, each answers 404 `not_available` before any read while `genesis_partners` is off. None of them calls Stripe. The referrer's standing and totals are `consumer-partner-get` ([The bank account](bank-account.md)).

## `consumer-partner-code-create`

It takes `{ code, check? }` (MESITA-6740). `code` is the referrer's choice, 3 to 6 letters, stored in capitals; anything else answers `400 bad_code`. With `check: true` it only reads whether the code is free and answers `200 { ok, code, available }`, writing nothing. Any guest may call it. Creating makes them a referrer on the way (`ensurePartner`), with no bank account and no Stripe. A chosen code is inserted once: a 23505 answers `409 code_taken`. An old app that sends no code gets one drawn (6 consonants); a 23505 then draws again, up to 5 times (`CREATE_TRIES`), and answers `busy`. A 23P01 is read again and never retried.

| Answer | HTTP | When |
| --- | --- | --- |
| `ok` | 200 | the code is stored; the answer carries it with its expiry |
| `bad_code` | 400 | the code is not 3 to 6 letters |
| `code_taken` | 409 | someone holds or ever held the chosen code: "That code is taken. Try another" |
| `has_active_code` | 409 | the referrer already has a live code, or one in its grace that renews (the answer carries it) |
| `no_profile` | 409 | the guest has no `consumers` row yet |
| `partner_deactivated` | 409 | the referrer left the program |
| `try_again` | 409 | the database still holds the last code live: "Your previous code is still ending. Try again in a minute" |
| `busy` | 503 | 5 drawn codes in a row were taken: "Couldn't make your code right now. Try again" |

Under a race the database is the last word. The unique `code` makes the loser draw again, and the one-live-code-per-referrer constraint answers `has_active_code`, so two creates at once leave one code.

**Accepted risk.** Making a code needs no identity check, so a second account could hand its own place the 20% discount. The commission is still paid only to a bank account Stripe verified, and only when staff press Pay.

## `consumer-partner-purchases-list`

The commissions on the referrer's codes, newest first. Each row has the date, the code, what was bought (`place_create`, `pro`, `max`, `upgrade`, `renewal`) with its plan, the place's public name, the amount paid, the commission (what the referrer keeps, after any take-back), `taken_back_cents`, the currency, `state` (where it stands: `clearing`, `needs_bank`, `ready`, `on_its_way`, `paid`, `on_hold`, `problem` or `void`; [The commission](commission.md)) and `paid_at`. It also carries `status`, a word older phone builds read (`pending`, `transferred` or `void`). It never carries the payer's name or any owner data.

## `consumer-partner-payouts-list`

The payouts Mesita sent to the referrer's bank account, newest first: the amount, the currency, when it was made and paid, and `state` (`on_its_way`, `paid`, `needs_bank` when the bank sent it back, or `problem`). A canceled payout sent nothing and is not listed.

## Shared rules of the two lists

Both read only this server's Stripe mode and say `test_mode`. A guest with no `partners` row answers 403 `not_partner`. A referrer who left still reads both lists. The reads are `_shared/partners/reads.ts`.
