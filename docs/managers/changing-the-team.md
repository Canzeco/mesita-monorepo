# Changing the team

**A team is one place's** (MESITA-7554, Pato, 2026-12-20: "el team de cada place se pone a nivel place"; this reverses MESITA-7536). Its owner, or Mesita staff, change a role, remove a person or invite one at that place only, and a member leaves that place only. Seven things change a place's team: a member's role changes, a member is removed, a member leaves, the place is transferred or handed to a member, Mesita staff revoke a seat, the place is removed, or it is deleted. The changes that end seats set `revoked_at`, never delete rows, and each keeps two promises: a place has at most one owner, and a team is never left with members but no owner.

## The place lock

The changes that could collide run inside SQL functions that first take `pg_advisory_xact_lock(hashtext('place_verification:' || place_id))`: `place_invite_accept`, `place_join_decide`, `place_code_spend_and_approve` and `place_verification_request_decide` (both through `internal.place_verification_grant`, which takes it), `place_transfer_owner`, `place_transfer`, `place_close`, `place_member_leave`, `place_member_revoke` and `place_archive`. Two of them on the same place run one after the other, so an invite accepted at the moment its place is deleted, or a member leaving while the place is transferred, cannot interleave. Removing a member and changing a role are the changes outside the lock; they guard themselves instead (below). All these functions are callable by the service role only.

## Changing a role

`business-member-role-set` with `{ place_id, manager_id, role }`, where `role` is `editor` or `viewer` (else 400 `bad_role`), owner or staff only (403 `owner_only`).

- The seat must be live on this place, else 404 "Member not found".
- The owner's seat has no role to change: 409 `cannot_change_owner`, "Make someone else the owner first".
- `setMemberRole` (`_shared/business/place-managers.ts`) updates only a row that is still a live editor or viewer of this place. If a handover or a remove got there first, no row changes and the door answers 409 `member_changed`.
- Audit action `member_role`, with the old and the new role.

## Removing a member

`business-member-remove` with `{ place_id, manager_id }`, owner or staff only (403 `owner_only`).

- The seat must be live on this place, else 404 "Member not found".
- The owner's seat cannot be removed here: 409 `cannot_remove_owner`, "Make someone else the owner first".
- `revokeMember` revokes only a row that is still a live **editor or viewer** of this place, recording the remover's email (or id) in `revoked_by`. If a handover made that member the owner between the read and the write, or another remove got there first, no row changes and the door answers 409 `member_changed`, "This member changed. Reload the team and try again."
- Audit action `member_remove`.

The removed person can be invited again, or claim the place again through [Verifications](../verifications/README.md).

## Handing the place over

An owner offers one place to another person, who accepts ([Transferring a place](joining-and-handing-over.md#transferring-a-place-to-another-person)). Mesita staff change a place's owner at once, on its Admin page: for an owner who cannot be reached, and for a place whose guests hold credit, which its owner cannot transfer.

`business-owner-transfer` with `{ place_id, manager_id }`, staff only: an owner gets 403 `staff_only`. It calls `place_transfer_owner`, which under the lock checks that `manager_id` is a live editor or viewer of this place (else 409 `not_an_editor`, "Only a member of the team can become the owner"), and then ends it the way a transfer ends (MESITA-7480): the old owner and everyone else with a seat there lose it, open invites and join requests end, and the chosen member becomes the owner, alone on the place. A pending offer and a Closing end with the old owner (the trigger `place_members_handover` drops the place's `place_handovers` row). In the same transaction it writes a `place_owner_changes` row with `via` `staff`, who did it, and the credit guests held. A payment on its way answers 409 `in_flight`; pressing it again after it worked answers ok, `already`. The old owner and each person whose seat ended get an email. Once the database has written, the door answers ok whatever happens to the audit row or the emails; a database error answers 500 with a `request_id` and fixed words, never the database's. The new owner now holds the team and the money. Card payments and credit sales pause until the new owner confirms or connects Stripe and signs the Partner agreement ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)); the same holds for every other way a place changes owner. Audit action `owner_transfer`. The body is `_shared/business/owner-transfer.ts`; the rules are pinned by `place_transfer_owner.test.sql`.

## Leaving

`business-place-leave` with `{ place_id }`, for the caller's own seat. In the console it is **Leave** on the place's row on Places and the **Leave this place** row under the team on the place's Settings › Team (MESITA-7696), for an editor or a viewer, and it asks first (`components/team/LeavePlace.tsx`). `place_member_leave` decides under the lock:

- No live seat → 404 `not_found`.
- The **owner** → 409 `take_out`: an owner never leaves; they transfer or remove the place on its Settings › Place page, which is what the web and the phone say for this code (`general.leaveOwner`, MESITA-7699), and guest credit is honoured ([Removing a place](joining-and-handing-over.md#removing-a-place)).
- Otherwise the seat ends with `revoked_by` `self`.

Audit action `place_leave`. After leaving, the console forgets the place in its side menu. The person can be invited again. Mesita staff with no seat have no Leave.

## Mesita staff revoke a seat

Staff revoke through `business-verification-decide` with `{ manager_id, decision: "revoke", successor_id?, note? }`, which only `super_admins` may call. In the apps it is the two-tap Revoke on the owner's row of the Team card shown on the place's **Admin** page, never on the owner's Team card ([The Team card](the-team-card.md)). The door calls `place_member_revoke` through `decideVerificationRpc` (`_shared/business/place-managers.ts`), which under the lock:

- Revokes the seat, writing the staff member's email in `revoked_by` and the note, if any, on the row.
- When the seat was the **owner's**: promotes `successor_id` if given (it must be a live editor or viewer of the place, else 400 `bad_successor`), otherwise the oldest live editor, else the oldest live viewer; with no member left the place has no owner. All open invites of the place are revoked.
- Writes its own `admin_operator_events` row (`verb` `update`, `source` `business-verification-decide`, `detail` with `decision` `revoke`, the seat, role, successor and how many invites ended).

It answers `{ ok: true, successor_id }`, or 404 when the seat was already gone. A place left with no owner can be claimed again from scratch.

## Deleting a place

Deleting a place in Admin (`admin-place-delete`) archives it through `place_archive` (`_shared/places/place-archive.ts`): under the lock it sets `places.status` to `archived`, revokes every live seat (`revoked_by` `place_archived`) and every open invite, all at one timestamp. An invite accepted at the same moment waits for the lock and then skips the archived place, so a deleted place keeps no seat at all. Running it again on an archived place closes the team again, so a retry finishes the job. What else deletion does is [Closure](../closure/README.md) and [Admins](../admins/README.md).

## The audit row

Every change made from Business leaves one row in `admin_operator_events`, through `recordTeamChange` (`_shared/business/team-audit.ts`):

- `verb` `edit`, `outcome` `succeeded`, `actor_user_id`, `place_id`, and `source` the Edge Function's name.
- `detail` `{ action, actor_role, …target }`, where `action` is `editor_invite`, `invite_resend`, `invite_cancel`, `member_role`, `member_remove`, `place_leave`, `join_accept`, `join_decline`, `place_close`, `place_close_cancel`, `place_transfer_offer` (and `_cancel`, `_accept`, `_decline`) or `owner_transfer`, and the target is the `manager_id`, `consumer_id`, `request_id`, `email` or `role` (an invite also records `emailed`).

It is best effort: the row is written after the change, and a failed write never undoes or fails the change. Staff decisions write their own row inside `place_verification_request_decide` (approve, reject) or `place_member_revoke` (revoke) instead, in the same transaction as the decision.
