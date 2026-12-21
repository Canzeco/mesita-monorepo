# Invites

The owner adds a member by typing that person's email (Google or not: they sign in with Google or an email code, MESITA-7565) and choosing a role, editor or viewer. The invite waits in `place_invites`, Mesita emails the person a join link, and the invite becomes a seat with that role the next time that email signs in to Mesita Business. An invite stays open 14 days.

## Sending one

An invite is to one place: its team ([Managers](README.md)).

`business-editor-invite` takes `{ place_id, email, role, resend? }`. `role` is `editor` or `viewer` (default `editor`), else 400 `bad_role`.

1. The email is trimmed and lower-cased. It must look like an email and be at most 320 characters, else 400 `bad_email`, "Enter a valid email".
2. The caller must be the place's owner or Mesita staff (`canManage`), else 403 `owner_only`. A stranger gets 404 first ([Seats and roles](seats-and-roles.md)).
3. Inviting your own email is 400 `self`, "You are already on this place's team".
4. With `resend: true`, `revokeOpenInviteTo` first ends the open invite to this email at this place, so the new one starts its 14 days again.
5. `insertInvite` (`_shared/business/place-invites.ts`, the one writer of the table) first revokes any invite for the same place and email older than 14 days, then inserts the new row. The unique index `place_invites_one_open` allows one open invite per place and email: a second answers 409 `already_invited`, "That email is already invited".
6. The row records `role` and `invited_by`: the owner's id, or null when Mesita staff sent it.
7. One email goes out (below).
8. One audit row is written ([Changing the team › The audit row](changing-the-team.md#the-audit-row)) with action `editor_invite` (or `invite_resend`), the email, the role and `emailed`.

The answer is `{ ok: true, invite, emailed }`, where `emailed` is `sent`, `skipped` or `failed`. The invite stands whatever became of the email.

## The email

`_shared/business/invite-email.ts` writes it and sends it through the one email sender, `_shared/integrations/email/email.ts` (Resend), with the idempotency key `place-invite-<invite id>`. The subject is "<inviter> invited you to <place> on Mesita"; the body says "<inviter> added you to <place> as an Editor" (or a Viewer) and what that role does, has one wine button, "Join the team", to `https://business.mesita.ai/join/<invite id>`, and a footer that says to sign in with Google with this email and the date the link ends. The inviter is the sender's name (owner or staff), else the part of their email before the @. The language follows the place's currency (`emailLanguage`: MXN Spanish, else English).

The sender sends nothing unless `EMAIL_API_KEY` and `EMAIL_FROM` are set, and never throws; then `emailed` is `skipped` and the person still joins by signing in. The Team card says which happened ([The Team card](the-team-card.md)).

## The join page

`business.mesita.ai/join/<id>` (`apps/web-business/src/app/(console)/join/[id]/page.tsx`). Signed out, the edge sends it to the Google sign-in and parks the path, so the person comes back here. Signed in, the page first reads the identity, which takes every open invite to this email, then asks `business-invite-get` with `{ invite_id }`:

- `joined`: the person now holds a seat → straight to the place.
- `other_account`: the invite is open and for another address → "This invite is for another account", naming that address and the role, with Sign out.
- `ended`, or 404 for an unknown invite or an archived place → "This invite has ended" (cancelled, used or older than 14 days), with Go to Places.

`business-invite-get` gives the invited address only in the `other_account` case, to the person holding the link.

## The table

`place_invites`: `id`, `place_id`, `email` (stored lower-cased and trimmed), `role` (`editor` or `viewer`, default `editor`), `invited_by`, `created_at`, `accepted_at`, `accepted_by`, `revoked_at`. An invite is **open** while `accepted_at` and `revoked_at` are both empty and it is less than 14 days old (`INVITE_DAYS`). An invite past 14 days is hidden everywhere and can no longer be accepted, but it still holds the one-open-invite index until the next invite to that email revokes it. The table is Edge-Function-only.

## Accepting

Acceptance happens on sign-in, with no tap. Every call to `business-identity-get`, which both the web console and the phone's Business side make when they open, first runs `place_invite_accept(email, consumer_id)` (`_shared/business/identity.ts`). For each open invite to the caller's email, the SQL function takes that place's lock (`pg_advisory_xact_lock` on `place_verification:<place id>`, the one every team change takes), then:

1. Skips the invite when its place is archived.
2. Seats the person at that place with the invite's role, unless they already hold a seat there.
3. Marks the invite accepted (`accepted_at`, `accepted_by`) either way.

It returns how many invites it took. Someone already on the team keeps their role: the invite is spent and changes nothing. The email must match exactly; an invite to another address of the same person waits for that address.

A failed acceptance never fails the sign-in. It is logged, and `business-identity-get` adds `invite_error`, "Your team invites could not be taken just now. Sign in again in a minute.", next to the places it could read. Both apps show that line above the list of places.

## Cancelling and expiry

- **Cancel.** The owner or staff cancel an open invite with `business-member-remove` and `{ place_id, invite_id }`: `revokeInvite` sets `revoked_at` on it. None open is 404 "Invite not found". The audit action is `invite_cancel`.
- **Expiry.** After 14 days the invite stops counting. `business-team-get` lists only invites younger than 14 days, and `place_invite_accept` ignores older ones.
- **Revoked with the team.** All open invites of a place are revoked when the place is deleted, removed or transferred, and when staff revoke or change its owner. An invite into a place with no owner would make an editor or a viewer its only member ([Changing the team](changing-the-team.md)).

## Who sees invites

`business-team-get` returns the open invites only to the owner and Mesita staff; editors and viewers see the members and no invites. On the Team card each open invite is a row with the email, "Invited <date>", its role, an amber Invited chip and, for the owner, Resend and a two-tap Cancel ([The Team card](the-team-card.md)).
