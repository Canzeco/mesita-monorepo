# The code

Each referrer has one live code at a time. Mesita draws it; the referrer chooses nothing. A code lasts 12 months, renews itself if it earned, and can be ended by an admin. This page covers its shape, how typed input is read, its life and renewal, and the share link.

## Shape

- **Drawn, never chosen.** A code is 8 symbols from a 28-symbol alphabet, `BCDFGHJKMNPQRSTVWXYZ23456789`: no vowels, so it cannot spell a word, and none of 0 O 1 I L, so it reads back without doubt. `generatePartnerCode` in `_shared/partners/code.ts` draws it from crypto random bytes by rejection sampling.
- **Shown grouped, shared plain.** Screens show it as XXXX-XXXX. Copy and Share send it without the hyphen.
- **Unique for ever.** A code string is never reused, by another referrer or by the same one.
- **Older codes.** Codes people typed themselves before codes were drawn (4 to 15 letters and digits) keep working and renewing, and show as stored.

## How typed input is read

A code can be typed in any case. The server strips spaces of every kind (NBSP included), ASCII and Unicode dashes and zero-width characters. It then checks that what is left is only ASCII letters and digits, and upper-cases it (`normalizePartnerCode`). So `bcdf-gh23`, `BCDF–GH23` and `BCDFGH23` are the same stored code. A character that upper-cases into two letters ("ß") is refused before it could match.

## Life

- **Twelve months.** A code works for 12 calendar months from its creation, to the same instant in UTC (`PARTNER_CODE_MONTHS`).
- **It stops** when it expires, when an admin deactivates it, or when its referrer leaves the program.
- **Where it lives.** Codes live in Mesita's own database (`partner_codes`), never in Stripe. Stripe is only ever charged the discounted amount.

## Renewal

A code that earned in its 12 months renews itself for 12 more on the same row. One that did not stays expired, and its referrer generates another.

- **The rule** is one SQL function, `partner_code_renews(code)`. A code renews when all of these hold: it is not deactivated; it is less than 30 days past its date; its referrer has not left and has made no newer code; and `partner_commissions` holds a paid row for it (`pending` or `transferred`, never `void`, `reversed` or `owed_back`) created in the 12 months before its `expires_at`.
- **The roll.** The pg_cron job `partner-codes-roll` runs `partner_codes_roll()` every day at 00:15 UTC. Each live code past its date that passes the rule gets `expires_at` plus 12 calendar months and `renewed_at = now()`, code by code. A code whose update fails (a 23P01 when its referrer's new code was inserted at the same moment) is skipped and logged with its code and SQLSTATE; every other code still renews. The job returns and logs `{ renewed, let_expire, skipped }`, and a second run changes nothing. Both functions run only as `service_role`.
- **Kill switch:** `select cron.unschedule('partner-codes-roll');`. Codes then expire on their date.
- **Late runs.** A renewal is at most 30 days late. If the job comes back within 30 days, a code that earned renews at its old date plus 12 months, unless its referrer made a newer code. A code ended 30 days or more stays expired.

## The grace

Between a code's date and the next roll, a code that will renew must not read as dead. For less than 25 hours after `expires_at` (`PARTNER_CODE_RENEWAL_GRACE_MS` in `_shared/partners/admin.ts`: the longest wait for the next 00:15 UTC run, plus an hour for a late run), every reader asks `partner_code_renews`. It takes the code as renewing only when the answer is exactly true; if the read fails, the reader fails, and the code is never assumed live.

A code that renews reads as it will after the roll. The check and the three starts accept it. `consumer-partner-get` (Me › Referrals) and `admin-partners-list` (Admin) show it `active` with the date the roll will write. `consumer-partner-code-create` answers `has_active_code` with it, so a second code cannot cost the renewal. A code in its grace that does not renew reads expired.

## The share link

Share sends `https://mesita.ai/r/<CODE>`.

- **In the phone app,** `mesita://r/<CODE>` opens Add a place with `?code=` (`apps/mobile/src/features/auth/links.ts`). The code is held in memory for that run of the app, so the next checkout field that opens, Add a place's or Upgrade's, starts with it typed and checks it like a typed code. Nothing is stored on the phone, and the server checks it again at the start. The app's own links to Me › Referrals are `/me/partners` and `/me/referrals`.
- **On the web,** the https link opens a page that shows the code with Copy code above Get the app ([Guest web](../guest-web/README.md)).
