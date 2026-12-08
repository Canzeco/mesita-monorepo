# The referrer's code and money

**`consumer-partner-code-create`** takes `{}` (anything sent is ignored). Any guest may call it: it makes them a partner on the way (`ensurePartner`), and Stripe need not be started. It inserts a drawn code with no lookup first; only a 23505 (the code is taken) draws again, up to 5 times (`CREATE_TRIES`), then it answers `busy`. A 23P01 is read again and never retried.

| Answer | HTTP | When |
| --- | --- | --- |
| `ok` | 200 | the code is stored; the answer carries it with its expiry |
| `has_active_code` | 409 | the partner already has a live code, or one in its grace that renews (the answer carries it) |
| `no_profile` | 409 | the guest has no `consumers` row yet |
| `partner_deactivated` | 409 | the partner left the program |
| `try_again` | 409 | the database still holds the partner's last code live: "Your previous code is still ending. Try again in a minute" |
| `busy` | 503 | 5 drawn codes in a row were taken: "Couldn't make your code right now. Try again" |

Under a race the database is the last word: the unique `code` makes the loser draw again, and the one-live-code-per-partner constraint answers `has_active_code`, so two creates at once leave one code.

**Accepted risk (Pato, "rec" at MESITA-6280's gate, d4).** A code needs no Stripe identity check, so a second account could hand its own place the 10% discount. The commission still waits for a verified Stripe account.

**`consumer-partner-purchases-list`** lists the commissions on the partner's codes, newest first: date, code, what was bought (`place_create`, `pro`, `max`, `upgrade`, `renewal`) with its plan, the place's public name, amount paid, commission (what the partner keeps, after any take-back), `taken_back_cents`, `owed_back_cents` (still owed), `netted_cents`, currency and status. No payer name and no owner data. **`consumer-partner-payouts-list`** lists the transfers Mesita made to the partner's account, newest first, each at what the transfer actually moved, and `dashboard`, whether Stripe's Express dashboard can be opened; the one-time login link is made only when the button asks (`{ dashboard_link: true }`), never on a read. Both read only this server's Stripe mode and say `test_mode`. A guest with no partners row answers 403 `not_partner`; a partner who left still reads both lists. With the flag off every partner function answers 404 `not_available` before any read and without calling Stripe.
