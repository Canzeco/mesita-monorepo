# The call to the place

The call proves a claim in under a minute: Mesita phones the number on the place's listing and a recorded voice says a 6-digit code; the person at the place types it into the claim screen and gets a seat at once. It works only when the listing has a phone in international form, and only one live code exists per person and place. Real calls are switched by the feature flag `claim_calls_live`; while it is off, nobody is dialled, the claim goes to the [hand check](the-hand-check.md), and only Mesita staff can use the test code 123456.

## The two doors

- `business-place-code-call` (`{ place_id, flow_id? }`) makes the code and places the call. Its work is `callPlaceCode` in `_shared/business/place-code-call-start.ts`.
- `business-place-code-check` (`{ place_id, code }`) checks what was typed. Its work is `checkPlaceCode` in `_shared/business/place-code-check.ts`.

Both need a Business session (Google). The code, the hash, the call and the voice are `_shared/business/place-call-code.ts`, the one writer of `place_verification_codes`.

## Calling

`business-place-code-call` makes sure the caller has a guest account, then, in order:

1. **The place.** It must exist and be `active` or `paused`, else 404 `not_found`.
2. **The phone.** The listing phone must start with `+` and hold 10 to 15 digits (`toE164`), else 400 `no_phone`, "This place has no phone to call".
3. **Already in.** A caller who already holds a live seat on the place, of any role, gets `{ ok: true, outcome: "already_owner" }` and no call.
4. **Someone else owns it.** Another person's live owner seat → 409 `claimed`, "Someone else already runs this place on Mesita. If that's wrong, report it to Mesita." No code, no call. With `join: true` the caller asks that owner to let them in (MESITA-7447): a request already waiting answers `{ ok: true, outcome: "asked" }`, one declined in the last 30 days 409 `join_declined`, and calls switched off 502 `call_failed`, since the test code proves nothing to an owner.
5. **The flag.** `claimCallMode` reads `claim_calls_live` now; a failed read counts as off. Off, a caller who is not a super-admin gets 502 `call_failed`, "We couldn't call this place. Ask Mesita to check by hand.": no code is stored, and the form opens the hand check. A failed super-admin read counts as not staff.
6. **The daily limit** (flag on only). `place_take_verification_send` counts calls in `place_verification_sends` over a rolling 24 hours: at most 3 per place and 5 per person. It locks the person first, then the place, so two calls by one person to two places count one after the other. Over either limit → 429 `too_many_calls`, "No more calls to this place today. Try tomorrow, or ask Mesita to check by hand." With the flag off nothing dials, so no slot is spent.
7. **The code.** On: six random digits. Off (staff only from here on): `TEST_CODE`, 123456. Either is stored as a hash ([below](#the-stored-code)), replacing any earlier code for this person and place, with 10 minutes to live and zero tries used.
8. **The call.** Off: no call; the answer is `{ ok: true, outcome: "calling", masked_phone, minutes: 10, test: true }`, and the screen says to type 123456. On: a Twilio call ([below](#what-the-call-says)); the answer is the same with `test: false`. A call Twilio refuses, or that times out after 10 seconds, deletes the stored code and answers 502 `call_failed`, "We couldn't call this place. Ask Mesita to check by hand."

Every call that rings (or would ring, in test) writes `claim_started` on the caller's upgrade flow when `flow_id` names one ([Claims from the guest app](from-the-guest-app.md)).

## What the call says

`placeCodeCall` posts to Twilio's Calls API with inline TwiML, from the place-facing number the Reservationist already uses to dial places (`reservationFromNumber`). The voice says hello, the code digit by digit, then "Again:" ("Repito:" in Spanish) and the code a second time, then thanks. A number starting `+52` hears Spanish (Polly Mia, "Hola, le llama Mesita. Su código para reclamar este lugar es…"); any other hears English (Polly Joanna, "Hello, this is Mesita. Your code to claim this place is…"). Twilio answers once the call is queued; whether anyone picked up is never known, since there is no status webhook. That is why the screen waits 30 seconds before it offers Call again.

The account is the same Twilio account (`TWILIO_ACCOUNT_SID`) that sends the guests' sign-in texts. When its balance runs out Twilio suspends it and both stop until it is topped up; the call then fails as `call_failed`.

## The stored code

`place_verification_codes` holds one row per place and person: `code_hash`, `attempts`, `expires_at`, `created_at`. Only a SHA-256 is kept, of `<place id>:<person id>:<code>`, so a code works only for the person it was said for. A test code is hashed with a `test:` prefix, so the same six digits stored while calls were off never pass a check made while they are on.

## Checking

`business-place-code-check` first refuses anything that is not six digits (400 `invalid`, "The code is six digits"). Then:

1. **Spend a try.** `place_take_code_try` adds one to `attempts` and returns the hash, in one statement, only while the code is younger than 10 minutes and fewer than 5 tries are used. Parallel guesses each pay. No live code, or no tries left → 410 `expired`, "This code ended. Call the place again for a new one."
2. **Compare.** `codeMatches` compares in constant time. A code a call said always counts. The test code counts only while the flag is off and the person is a super-admin, both read again now.
3. **Wrong.** 400 `wrong_code` with `tries_left`: "That's not the code the call said. 4 tries left." The fifth wrong try answers `expired`.
4. **Right.** `place_code_spend_and_approve` deletes the code row and calls `internal.place_verification_grant` with method `phone_code` in one transaction. Only one request can delete the row, so two right answers at once make one seat. If the approval fails, the delete rolls back and the code still works. The answer is `{ ok: true, outcome: "verified" }`, or `"asked"` when the place has an owner, who is emailed; 409 `join_declined` or `join_limit` when they may not ask now. What the approval writes is [What an approval writes](approval.md).

A right code that made the caller the owner writes `claim_verified` on their open upgrade flow for the place.

## The flag

`claim_calls_live` is a key of `app_config.feature_flags`, declared in `_shared/core/flags.ts` and read on the server by `flagOn`. It is off unless the stored value is `true`, and it changes only by a migration. While it is off, a claim is proved only by the hand check. The exception is the test code, kept so staff can walk the flow without phoning a restaurant: only a super-admin (`checkSuperAdmin`) can claim with it.
