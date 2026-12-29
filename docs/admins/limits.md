# Limits

Every rate limit the server enforces lives in one table, `app_limits`, and is set on Settings › Limits (`/limits`). A limit counts how often one subject (a guest, a phone number, a place, a caller) does one thing inside a rolling window, and refuses past its number. This page explains how a limit is counted, lists every limit and what a refused caller sees, and describes the console page.

## How a limit works

**The table.** `app_limits` holds one row per named limit: `key`, `max`, `window_seconds`, `enabled`, `updated_at`. The window is fixed per key; only the number and the on/off switch are editable. A database reset keeps `app_limits`.

**Taking a slot.** The SQL function `limit_take(key, subject)` is atomic (one advisory lock per key and subject). It counts the subject's takes inside the window, then either:

- records one more in `app_limit_takes` and answers **allowed**, or
- writes a row to `app_limit_hits` and answers **refused**, with `retry_at`, the moment a slot frees.

Two calls racing for the last slot let exactly one through. A limit that is off, or a key that does not exist, allows and logs nothing. Every window `limit_take` counts rolls: a slot frees one full window after the take that used it. `limit_take` reads the row on every take, so a saved number applies to the very next take. Each call also sweeps takes and hits older than 90 days.

**One act, one slot.** A take may name the act it belongs to: `limit_take(key, subject, ref)`, with a purchase's request id or an add's own id. A second take with the same ref inside the window takes nothing, so two taps of one purchase spend one slot. A give-back by ref returns that act's slot and no other.

**Subjects are never in clear.** A subject is an id or a hash, never a phone number or a name. Every hashed subject (a phone number, a caller number and day, an address) is an HMAC keyed on the Edge Function secret `PHONE_HASH_KEY` (read by `limitHashKey`), never the service-role key, so rotating the service key resets no count. A door that must hash while `PHONE_HASH_KEY` is unset fails closed: it answers 500 and does not do what it guards (no SMS, no paid Google call, no recorded view or ad; the reservation line goes to its capped step). It never hashes on another key.

**Where the code is.** Edge Functions call limits through `_shared/core/limits.ts` (the typed caller, the key list `LIMITS` and `limitSubjectHash`). Both tables are RLS-on with no policy; `limit_take` is `security definer` and runs for `service_role` only.

## Every limit

The list is `LIMITS` in `_shared/core/limits.ts`. Live numbers are on Settings › Limits, not here.

- **Voucher purchases per guest** (`voucher_buys_per_guest_day`, 24 hours, by account). `consumer-voucher-buy` takes one slot per purchase (by its request id) before Stripe is asked and gives it back when the tap opened no purchase. Refused: 429 `daily_limit` with `retry_at`; the phone says "You've reached the purchase limit for now. You can buy again at {time}." ("Try again later." with no time), in the guest's language. A take that cannot be asked refuses the buy.
- **Free test adds per day** (`free_test_adds_per_day`, 24 hours, 20, for everyone together). Temporary: a place added with mesita.ai's test button takes one ([the free test add](../creation/paid-add.md#the-free-test-add-temporary)). Switched off, this one refuses instead of allowing.
- **Quick Checkout starts per visitor address** (`quick_checkout_starts_per_address_hour`, 1 hour, 10, by a keyed hash of the address). A visitor with no account starting to buy a voucher on mesita.ai takes one. Beside it, `wallet_quick_open` keeps 6 unpaid purchases per address and 10 in all at one place; those two are fixed numbers in `_shared/wallet/quick-start.ts`, not rows here.
- **Vouchers taken through a link per guest** (`voucher_link_claims_per_account_day`, 24 hours, 10, by account). Taking a voucher at its `mesita.ai/v/` link takes one.
- **Pay Bill checkouts per guest** (`pay_bill_checkouts_per_guest_hour`, 1 hour, by guest). Taken inside `pay_bill_open` (`service-bill-open`: the waiter's scan or Send again) just before a new bill row; re-opening a running bill takes none, and a failed open gives its slot back. Refused: 429 `checkout_limit`; the waiter reads "This guest can't start another checkout right now. Try again later.", and for 2 minutes the guest's QR screen says they reached the hourly limit (read from the hits by `consumer-pay-code-get`). A per-place hourly cap stays in SQL.
- **Sign-in code requests per phone number** (`sign_in_codes_per_phone_hour`, 1 hour, by a keyed hash of the number). Every SMS code, sign-in and phone change, taken in the Auth SMS hook before Twilio is asked. Refused: no SMS, and "Too many codes for this number. Try again in N minutes." A take that cannot be asked sends the code anyway, so a broken counter never locks every guest out.
- **Sign-in code texts for everyone together** (`sign_in_codes_per_day`, 24 hours, one count for every number, a keyed hash of the constant "all"). Caps SMS pumping across many numbers. Taken after the number's own slot (`deliverSignInCode`, `_shared/consumers/sign-in-code.ts`).
- **Partner-code checks per session** (`partner_code_checks_per_session`, 24 hours, by account). `consumer-partner-code-check`, `business-partner-code-check` and `consumer-partner-code-create` each take one before saying whether a code exists. Refused: 429 `limit` with `retry_at`, "Too many codes tried. Try again later". Not listed on the page while its feature is off (`OFF_FEATURE_LIMITS` in `limits/actions.ts`, MESITA-7318): the door answers 404 before the limit is taken.
- **Balance limit requests per place** (`credit_requests_per_place_month`, 30 days, by place, live and test mode counted together). `business-credit-line-request` takes it before the row is stored and gives it back when nothing was stored. Refused: `request_limit` with `retry_at`; the console says "Your place has reached its number of balance limit requests. You can ask again on {day}."
- **Google search suggestions per caller** (`google_suggests_per_caller_hour`, 1 hour). `consumer-places-suggest` takes one before asking Google.
- **Google place-name lookups per caller** (`reverse_geocodes_per_caller_hour`, 1 hour). `consumer-geocode-reverse` takes one before asking Google.
- **Ask turns per member** (`ask_turns_per_member_day`, 24 hours). `consumer-memo-ask` takes one per turn (`_shared/discovery/memo-ask.ts`). Not listed on the page while Memo chat is off (`OFF_FEATURE_LIMITS`, MESITA-7319).
- **Memo turns by visitors of mesita.ai** (24 hours both): `ask_turns_per_visitor_day` per address, and `ask_turns_visitors_day` for every visitor together. A turn with no account takes one of each. Not listed on the page while Memo chat is off (`OFF_FEATURE_LIMITS`, MESITA-7319).
- **Premier ad impressions and taps per caller** (`premier_ad_records_per_caller_day`, 24 hours). `consumer-premier-ad-record` takes one per record. Refused: 429 `limit` with `retry_at`.
- **Signed-out place opens per address and place** (`anonymous_views_per_address_place_hour`, 1 hour). `consumer-activity-track` takes one for a signed-out open (`_shared/social/activity-record.ts`). Refused: the call still answers ok and records nothing.
- **Batches of place cards seen per caller** (`impression_batches_per_caller_hour`, 400 in 1 hour). `consumer-impressions-record` takes one per batch. Refused: the call still answers ok and counts nothing.
- **Share-link opens recorded per caller** (`share_opens_per_caller_hour`, 1 hour, by user id, else a keyed hash of the address). `consumer-share-open-track` takes one before writing a `share_opens` row.
- **Notifications to card holders per place** (`place_notices_per_place_week`, 7 days, by place, starts at 1). `business-notices-send` takes it after the words pass the check and gives it back when nothing was sent. Refused: 429 `notice_limit` with `retry_at` ([A place's notification](../notifications/place-notices.md)).
- **Rewards card scans per card** (`reward_scans_per_card_hour`, 1 hour, by the card) and **Rewards marked Given per card** (`reward_gives_per_card_hour`, 1 hour, by the card). For `service-reward-scan` and `service-reward-redeem` ([Rewards](../rewards/README.md)); a refused scan answers 429 `card_scan_limit` with `retry_at` and counts nothing. None is per address, because phones on one carrier share an address.
- **Contact messages from mesita.ai per visitor address** (`contact_messages_per_caller_hour`, 1 hour, 5, by a keyed hash of the address). `consumer-contact-send` takes one before storing the message ([Reports](reports.md)). Refused: 429 `limit` with `retry_at`.
- **Calls to Mesita's reservation line per caller number** (`inbound_calls_per_caller_day`, by a keyed hash of the caller's number and their local day, so the count restarts at midnight). The inbound agent's first step takes a slot before the call goes on. Refused: the agent says one line and hangs up. A take that cannot be asked lets the call through. Settings › Reservations › Calls shows the number with a link here. See [Reservations](../reservations/README.md).
- **Reservation requests per guest** (`reservations_per_guest_month`, a calendar month in Mexico City, by guest). The one limit `limit_take` never counts: the guest's own tickets of the month are the count, whatever they became, plus one `app_limit_takes` row for each change they asked for (`reservation_move_take`), test ones out. It is the only limit on a guest's reservations; the daily one is retired, do not rebuild it (MESITA-7258). `consumer-reservation-create` reads the number and `reservation_insert_capped` counts and inserts under one lock; a refusal there writes the hit. Switched off, no monthly cap. Its `window_seconds` is only filler for the column, so the console says "per calendar month" instead. Refused: 409 `reservation_limit_reached` with `limit`. See [The monthly cap](../reservations/reservation-cap.md).

**Guards outside `app_limits`.** Some guards keep their own numbers in code: `place_take_code_try`, `place_create_ip_take`, `business_search_take`, `place_take_verification_send`, `wallet_gift_link_guard`, `reservation_insert_capped`. Nothing counts place adds: the daily limit `places_added_per_account_day` is retired, do not rebuild it. The Add sheet's preview is metered separately, by a Creation setting (`_shared/places/create-quota.ts`).

## The functions

Both are super-admin only (`_shared/admin/limits.ts`).

- **`admin-limits-list`** answers every key in `LIMITS`, in that order: its plain-English name, `max`, `window_seconds`, `window` (words, only for a count that is not a rolling window), `enabled`, `updated_at` (all null for a key with no row), its `ceiling`, and its hits in the last 24 hours and 7 days; plus the last 50 hits of all limits (key, time, and the subject as stored: an id or a hash).
- **`admin-limit-set`** takes `{ key, updated_at, max?, enabled? }` and changes the number, the switch, or both, only on the version the page read: a stale `updated_at` answers 409 `config_conflict` and writes nothing. `max` is a whole number from 1 to the key's ceiling (`LIMIT_CEILINGS`). A zero, negative, fraction or over-ceiling number, a `window_seconds`, an unknown field or an unknown key answers 400; a key with no row answers 404. A save that changes nothing writes and logs nothing. Each change writes one `admin_operator_events` row (verb update, source `admin-limit-set`) naming the admin, the limit, and the old and new number and switch, so Activity › Logs shows "Limit Voucher purchases per guest: (old) → (new), by …".

## The page

**Settings › Limits** is at `/limits`, the row above Etcetera. It is its own page since 2026-12-20 (Pato, MESITA-7532: "limits must be own page"); before, it was a card on Etcetera (`/security`), which now holds only the read-only feature flags ([Money and Notifications](money-and-notifications.md)). It has one card:

- **Limits**: one row per limit with its name, window, number (1 to its ceiling) and on/off switch, saved by the page's one Save, row by row: a refused row is named, the rows before it are saved. A limit with no row reads "Not set up". The two reservation limits are on Settings › Reservations instead, the same table (`LimitRows.tsx`, `use-limits.ts`; MESITA-7452).

The page shows no hits: the per-limit counts and the Recent hits card left on 2026-12-18 (Pato, MESITA-7374: a Settings page holds no logs). `admin-limits-list` still returns them.

No page lists suspended guests or closed tickets: guests are never suspended. The cards left in MESITA-7318, and MESITA-7275 removed the dormant mechanism behind them (`consumer_bill_closed()` and the functions `admin-security-list` and `admin-consumer-reinstate`; MESITA-7614 dropped `consumer_suspensions` and MESITA-7633 dropped `consumer_bill_closures`), after production held no row in either table.
