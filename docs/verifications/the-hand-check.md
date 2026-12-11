# The hand check

The hand check is the claim that always works: the person says who they are and leaves a WhatsApp number, and a person at Mesita writes to them and decides. It is the only way in for a place with no phone on its listing, the fallback when the call fails, and the way to report a place someone else owns. This page covers sending the request; deciding it is [Reviewing requests](reviewing-requests.md).

## Sending a request

`business-verification-request` takes `{ place_id, name, role, contact, note?, flow_id? }`. It makes sure the caller has a guest account, then runs `requestVerification` (`_shared/business/place-verification.ts`, the one writer of `place_verification_requests`):

1. **The place** must exist and be `active` or `paused`, else 404 `not_found`.
2. **Already in.** A caller with a live seat on the place gets `{ ok: true, outcome: "already_owner" }`.
3. **Already waiting.** A pending request by the same person for the same place gets `{ ok: true, outcome: "already_pending" }`. A unique index (`place_verification_requests_one_pending`) holds one pending request per person and place.
4. **Lengths.** Name and role at most 80 characters, the WhatsApp number 40, the note 500, else 400 `invalid`.
5. **Missing details.** A request without name, role or number answers `{ ok: true, outcome: "needs_details" }` and stores nothing.
6. **The number** is turned into E.164 ([below](#the-whatsapp-number)). A number that cannot be read answers 400 `invalid_contact`, "Write a WhatsApp number we can reach you at, with its country code, e.g. +52 55 1234 5678", and nothing is stored.
7. **Three a day.** `place_verification_request_create` counts the person's requests over a rolling day and inserts the new one, both under a lock on the person, so parallel sends cannot all pass the count. A fourth → 429 `too_many_requests`, "You can send three requests a day. Try again tomorrow."

The answer is `{ ok: true, outcome: "pending" }`. A filed request writes `claim_started` on the caller's upgrade flow when `flow_id` names one ([Claims from the guest app](from-the-guest-app.md)).

The door never says whether someone else runs the place. A report against an owner is an ordinary request whose note says so.

## The WhatsApp number

Staff open a chat from a link built from the stored number, so the number is stored in E.164 (`+525512345678`) and a link never opens a stranger's chat. `whatsAppE164` reads what the person typed:

- With a `+`: kept as written.
- With `00` in front: the `00` is dropped and the country kept.
- Ten digits: the place's country code is added. The country comes from the place's currency (`callingCodeForCurrency`): MXN → 52, USD → 1. Any other currency has no code, so a local number is refused.
- The place's country code typed without its plus (`52 55 …`): kept.
- Mexico's retired mobile `1` after 52 (`+52 1 55…`) is dropped, since WhatsApp has no such number.

The result must hold 8 to 15 digits. `whatsAppUrl` turns a stored E.164 number into `https://wa.me/<digits>`; an older request that holds a number without a country gets no link.

## The table

`place_verification_requests`: `id`, `place_id`, `consumer_id`, `name`, `role`, `contact` (the WhatsApp number), `note`, `status` (`pending`, `approved`, `rejected`), `reviewer_email`, `decision_note`, `created_at`, `decided_at` (set exactly when the status leaves `pending`). Edge-Function-only.

## After sending

The claim screen shows "Mesita is checking your claim" and the place waits under **Yours** on Business › Places with state `pending` and a View link. Nothing else reaches the person automatically:

- **Approved:** the place appears under Yours as a place they run, the next time Business reads their places. Mesita's WhatsApp message, if any, is written by hand.
- **Rejected:** the row turns to the rejected state, shows the staff note ("decision_note") when there is one, and offers Claim again. `business-identity-get` shows the newest request per place; an approval followed by leaving shows nothing.

How Places draws these rows is [Business app › Finding and adding a place](../business-app/finding-and-adding-a-place.md).
