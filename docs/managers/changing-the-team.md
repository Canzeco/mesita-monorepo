# Changing the team

On the website the owner changes the team of the whole [organization](organizations.md), every place at once; the doors below change one place, for Mesita staff on Admin and the deprecated phone app. Six things change a place's team: a member's role changes, a member is removed, or the place is handed to a member; a member leaves; Mesita staff revoke a seat; or the place is deleted. The ones that end seats set `revoked_at`, never delete rows, and each keeps two promises: a place has at most one owner, and a team is never left with members but no owner.

## The place lock

The changes that could collide run inside SQL functions that first take `pg_advisory_xact_lock(hashtext('place_verification:' || place_id))`: `place_invite_accept`, `place_verification_approve`, `place_verification_decide`, `place_transfer_owner`, `place_member_leave` and `place_archive`. Two of them on the same place run one after the other, so an invite accepted at the moment its place is deleted, or an owner leaving while an editor is being approved, cannot interleave. Removing a member and changing a role are the changes outside the lock; they guard themselves instead (below). All these functions are callable by the service role only.

## Changing a role

`business-member-role-set` with `{ place_id, manager_id, role }`, where `role` is `editor` or `viewer` (else 400 `bad_role`), owner or staff only (403 `owner_only`).

- The seat must be live on this place, else 404 "Member not found".
- The owner's seat has no role to change: 409 `cannot_change_owner`, "Make someone else the owner first".
- `setMemberRole` (`_shared/business/place-managers.ts`) updates only a row that is still a live editor or viewer of this place. If a handover or a remove got there first, no row changes and the door answers 409 `member_changed`.
- Audit action `member_role`, with the new role.

## Removing a member

`business-member-remove` with `{ place_id, manager_id }`, owner or staff only (403 `owner_only`).

- The seat must be live on this place, else 404 "Member not found".
- The owner's seat cannot be removed here: 409 `cannot_remove_owner`, "Make someone else the owner first".
- `revokeMember` revokes only a row that is still a live **editor or viewer** of this place, recording the remover's email (or id) in `revoked_by`. If a handover made that member the owner between the read and the write, or another remove got there first, no row changes and the door answers 409 `member_changed`, "This member changed. Reload the team and try again."
- Audit action `member_remove`.

The removed person can be invited again, or claim the place again through [Verifications](../verifications/README.md).

## Handing the place over

An owner moves a place by offering it to another person, who accepts ([Joining and handing over](joining-and-handing-over.md)). Mesita staff hand one over at once, on its Admin page: for an owner who cannot be reached, and the only way a place whose guests hold credit changes owner, a Closing place included (MESITA-7481).

`business-owner-transfer` with `{ place_id, manager_id }`, staff only: an owner gets 403 `staff_only`, which names Move on their Organization page. It calls `place_transfer_owner`, which in one transaction, under the place lock and the place's sale lock:

- checks that `manager_id` is a live editor or viewer of this place, else 409 `not_an_editor`, "Only a member of the team can become the owner";
- refuses with 409 `in_flight` while a payment is on its way there, because it would settle with the old owner;
- ends every other seat, the old owner's too, with the open invites and the waiting requests to join. A pending offer and Closing end with the old owner;
- makes the chosen member the owner. The place goes to their organization, whose team gets its seats;
- writes a `place_owner_changes` row with `via` `staff`, the staff member, and the credit guests held.

Pressing again answers ok, `already`, and changes nothing. The old owner and each person whose seat ended get an email (`staff_moved` and `seat_ended` in `organization-emails.ts`). Once the database has written, the door answers ok whatever happens to the audit row or the emails. A database error answers 500 with a request id and "We could not confirm this. Reload before trying again.", never the database's own words. Card payments and credit sales pause until the new owner confirms or connects Stripe and signs the Commerce account ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)); the same holds for every other way a place changes owner. Audit action `owner_transfer`.

## Leaving

`business-place-leave` with `{ place_id }`, for the caller's own seat. In the console it is **Leave** on the organization's row of Account › Organizations, for an editor or a viewer, one call per place of it; an owner's row has none, and takes the place out on the Organization page. On the phone it is a card on General, which an owner does not see. Both ask first. `place_member_leave` decides under the lock:

- No live seat → `not_found` (404).
- An **owner** → `take_out`, 409, with a team or alone: every place is in its owner's organization (MESITA-7469), so it leaves through Move or Remove on the Organization page, and guest credit is honoured ([Taking a place out](joining-and-handing-over.md#taking-a-place-out)). The older answers (`transfer_first`, and a sole owner leaving with the place's open invites) are still in the function and reached by no place.
- An editor or a viewer leaves.

The seat is revoked with `revoked_by` `self`. Audit action `place_leave`, labelled with the role the caller held. After leaving, the console forgets the place in its side menu. The person can claim the place again or be invited again. Mesita staff have no seat and no Leave card.

## Mesita staff revoke a seat

Staff revoke through `business-verification-decide` with `{ manager_id, decision: "revoke", successor_id?, note? }`, which only `super_admins` may call. In the apps it is the two-tap Revoke on the owner's row of the Team card shown on the place's **Admin** page, never on the Organization page ([The Team card](the-team-card.md)). `place_verification_decide`, under the lock:

- Revokes the seat, writing the staff member's email in `revoked_by` and the note, if any, on the row.
- When the seat was the **owner's**: promotes `successor_id` if given (it must be a live editor or viewer of the place, else 400 `bad_successor`), otherwise the oldest live editor, else the oldest live viewer; with no member left the place has no owner. All open invites of the place are revoked.
- Writes its own `admin_operator_events` row (`verb` `update`, `source` `business-verification-decide`, `detail` with `decision` `revoke`, the seat, role, successor and how many invites ended).

It answers `{ ok: true, successor_id }`, or 404 when the seat was already gone. A place left with no owner can be claimed again from scratch.

## Deleting a place

Deleting a place in Admin (`admin-place-delete`) archives it through `place_archive` (`_shared/places/place-archive.ts`): under the lock it sets `places.status` to `archived`, revokes every live seat (`revoked_by` `place_archived`) and every open invite, all at one timestamp. An invite accepted at the same moment waits for the lock and then skips the archived place, so a deleted place keeps no seat at all. Running it again on an archived place closes the team again, so a retry finishes the job. What else deletion does is [Closure](../closure/README.md) and [Admins](../admins/README.md).

## The audit row

Every change made from Business leaves one row in `admin_operator_events` through `recordTeamChange` (`_shared/business/team-audit.ts`):

- `verb` `edit`, `outcome` `succeeded`, `place_id`, `actor_user_id`, and `source` the Edge Function's name.
- `detail` `{ action, actor_role, …target }`, where `action` is `owner_transfer`, `member_role`, `member_remove`, `invite_cancel`, `invite_resend`, `editor_invite` or `place_leave`, `actor_role` is `owner`, `editor`, `viewer` or `superadmin`, and the target is the `manager_id`, `invite_id`, `email`, `role` or `member_id` (an invite also records `emailed`).

It is best effort: the row is written after the change, and a failed write never undoes or fails the change. Staff decisions write their own row inside `place_verification_decide` instead, in the same transaction as the decision.
