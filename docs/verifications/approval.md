# What an approval writes

Both proofs end in one SQL function, `internal.place_verification_grant(place, person, method, request, reviewer, note)`. It decides the role, writes the seat and closes any waiting request, all under the place lock. The rule fits in a line: the first person approved on a place becomes its owner, anyone after that asks that owner to let them in and gets no seat ([Asking to join](../managers/joining-and-handing-over.md#asking-to-join), MESITA-7447), and someone who already sits on the place keeps their role.

## Who calls it

- **The call:** `place_code_spend_and_approve`, after the right code, with method `phone_code` ([The call to the place](the-call.md)).
- **The hand check:** `place_verification_decide` on Approve, with method `review`, the request's id, the reviewer's email and the note ([Reviewing requests](reviewing-requests.md)).

Both run with the service role only; no client can call them. The grant itself sits in schema `internal`, which only those SQL functions can reach.

## What it does

1. Takes no number of days: every seat is written with `expires_at` `'infinity'`. The Edge Functions pass no days. The two callers still have a `p_days` parameter with a default of 365, which neither uses (`place_code_spend_and_approve` only checks that it is between 1 and 730), until a later migration drops it.
2. Takes the place lock, `pg_advisory_xact_lock` on `place_verification:<place id>`, the same lock invite acceptance, handover, leave, staff decisions and place deletion take ([Managers › Changing the team](../managers/changing-the-team.md#the-place-lock)).
3. With a request id: marks that request `approved` (with `decided_at`, the reviewer and the note) only if it is still pending for this place and person. If it is not, it returns `{ ok: false }` and writes nothing, which the decision door turns into 409 `not_pending`.
4. Frees the owner seat from a legacy owner row whose finite end date has passed (`revoked_by` `expired`). Rows written today never expire, so this touches only old data.
5. Picks the role. A person who already holds a live seat keeps its role; an owner proving again stays owner. Otherwise: **owner** when the place has no live owner. When it has one, no seat is written: a request to join is, and the steps below are skipped but the last.
6. Writes the seat. An existing live seat gets the new `method`, `verified_at` now, `expires_at` infinity and the note. Otherwise a new `place_members` row is inserted.
7. Closes every other pending request by this person for this place as approved, with "Verified by <method>" as the note when there was none. A person who sent a hand check and then passed the call does not leave a stale request in the queue.

It returns `{ ok: true, member_id, role, ask }`: `member_id` is the seat's id, null when it only asked. The decision door answers `role`, or `role: null` with `ask` (`waiting`, `declined` or `limit`); the claim screen shows "This place is yours on Mesita" or "You asked to join".

## Consequences

- **One owner.** The role choice runs under the lock and the unique index `place_members_one_owner` backs it, so two claims approved at the same moment never make two owners.
- **A reported place stays with its owner.** Approving a report against an owned place asks the owner to let the reporter in. The admin console says so first ("Already has an owner: approving asks that owner"). To make the reporter the owner, staff revoke the current owner first ([Managers › Changing the team](../managers/changing-the-team.md#mesita-staff-revoke-a-seat)) and approve after, or accept the request and hand the place over (Make owner on the place's Admin page).
- **The upgrade flow.** An approval or a right code that made the person the owner writes `claim_verified` on their upgrade flow for the place, when they have one ([Claims from the guest app](from-the-guest-app.md)).

What a seat lets the person do is [Managers › Seats and roles](../managers/seats-and-roles.md).
