# Invites

The owner adds an editor by typing that person's Google email. The invite waits in `place_invites` and becomes an editor seat the next time that email signs in to Mesita Business. Nothing is sent: Mesita writes no email and no message, so the owner tells the person to sign in. An invite stays open 14 days.

## Sending one

`business-editor-invite` takes `{ place_id, email }`.

1. The email is trimmed and lower-cased. It must look like an email and be at most 320 characters, else 400 `bad_email`, "Enter a valid email".
2. The caller must be the owner or Mesita staff (`canManage`), else 403 `owner_only`. A stranger gets 404 from the access gate first ([Seats and roles](seats-and-roles.md)).
3. Inviting your own email is 400 `self`, "You are already on this place's team".
4. `insertInvite` (`_shared/business/place-invites.ts`, the one writer of the table) first revokes any invite for the same place and email older than 14 days, then inserts the new row. An open invite for the same place and email already exists → 409 `already_invited`, "That email is already invited" (the unique index `place_invites_one_open`).
5. The row records `invited_by`: the owner's id, or null when Mesita staff sent it.
6. One audit row is written ([Changing the team › The audit row](changing-the-team.md#the-audit-row)) with action `editor_invite` and the email.

The answer is `{ ok: true, invite: { id, email, created_at } }`.

An invite can be sent to an email that already holds a seat on the place; accepting it later changes nothing.

## The table

`place_invites`: `id`, `place_id`, `email` (stored lower-cased and trimmed), `invited_by`, `created_at`, `accepted_at`, `accepted_by`, `revoked_at`. An invite is **open** while `accepted_at` and `revoked_at` are both empty and it is less than 14 days old (`INVITE_DAYS`). An invite past 14 days is hidden everywhere and can no longer be accepted, but it still holds the one-open-invite index until the next invite to that email revokes it. The table is Edge-Function-only.

## Accepting

Acceptance happens on sign-in, with no tap. Every call to `business-identity-get`, which both the web console and the phone's Business side make when they open, first runs `place_invite_accept(email, consumer_id)` (`_shared/business/identity.ts`). The SQL function, for each open invite to the caller's email:

1. Skips the invite when its place is archived.
2. Takes the place's lock (`pg_advisory_xact_lock` on `place_verification:<place id>`), the same lock every team change takes, and checks again that the place was not archived while it waited.
3. Inserts an editor seat (`method` `invite`, note "Invited by the owner"), unless the person already holds a live seat of any role there.
4. Marks the invite accepted (`accepted_at`, `accepted_by`) either way.

It returns how many invites it took. The email must match exactly; an invite to another address of the same person waits for that address.

A failed acceptance never fails the sign-in. It is logged, and `business-identity-get` adds `invite_error`, "Your team invites could not be taken just now. Sign in again in a minute.", next to the places it could read. Neither app displays that line today.

## Cancelling and expiry

- **Cancel.** The owner or staff cancel an open invite with `business-member-remove` and `invite_id` (never together with `manager_id`, which is 400). `revokeInvite` sets `revoked_at` on an invite that is still open; anything else is 404 "Invite not found". The audit action is `invite_cancel`.
- **Expiry.** After 14 days the invite stops counting. `business-team-get` lists only invites younger than 14 days, and `place_invite_accept` ignores older ones.
- **Revoked with the team.** All open invites of a place are revoked when the place is deleted, when staff revoke its owner, and when a sole owner leaves. An invite into a place with no owner would make an editor its only member ([Changing the team](changing-the-team.md)).

## Who sees invites

`business-team-get` returns the open invites only to the owner and Mesita staff; an editor sees the members and no invites. On the Team card each open invite is a row with the email, "Invited <date>", an amber Invited chip and, for the owner, a two-tap Cancel ([The Team card](the-team-card.md)).
