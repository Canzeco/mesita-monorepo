# Changing the team

**A team is the organization's, always, never one place's** (MESITA-7536, Pato, 2026-12-20). Its owner changes a role, removes a person or invites one for every place of the [organization](organizations.md) at once, and a member leaves every place at once. One door does it all, `business-organization-team-set`. What still changes one place's seats is about the place itself: Mesita staff hand it to another owner or revoke its owner, or it is deleted. The changes that end seats set `revoked_at`, never delete rows, and each keeps two promises: a place has at most one owner, and a team is never left with members but no owner.

## The place lock

The changes that could collide run inside SQL functions that first take `pg_advisory_xact_lock(hashtext('place_verification:' || place_id))`: `place_invite_accept`, `place_verification_approve`, `place_verification_decide`, `place_transfer_owner`, `organization_member_set` (every place of the organization, in order) and `place_archive`. Two of them on the same place run one after the other, so an invite accepted at the moment its place is deleted, or a person removed while a place joins, cannot interleave. All these functions are callable by the service role only.

## Changing a role

`{ organization_id, action: "role", consumer_id, role }`, where `role` is `editor` or `viewer` (else 400 `bad_role`), owner or staff only (403 `owner_only`). `organization_member_set` gives the person that role at every place, one they did not have yet included.

- They must hold a live seat in the organization, else 404 "Member not found".
- The owner has no role to change: 409 `cannot_change_owner`.
- If the organization's places changed while it waited for the locks, nothing is written: 409 `changed`.
- Audit action `organization_role`, with the new role.

## Removing a member

`{ organization_id, action: "remove", consumer_id }`, with the same refusals. The same function ends every seat the person holds in the organization, with the remover's email (or id) in `revoked_by`. Audit action `organization_remove`.

The removed person can be invited again, or claim the place again through [Verifications](../verifications/README.md).

## Handing the place over

An owner offers one place to another person, who accepts ([Moving a place](joining-and-handing-over.md#moving-a-place-to-another-person)). Mesita staff change a place's owner at once, on its Admin page: for an owner who cannot be reached, and for a place whose guests hold credit, which its owner cannot move.

`business-owner-transfer` with `{ place_id, manager_id }`, staff only: an owner gets 403 `staff_only`. It calls `place_transfer_owner`, which under the lock checks that `manager_id` is a live editor or viewer of this place (else 409 `not_an_editor`, "Only a member of the team can become the owner"), and then ends it the way a move ends (MESITA-7480, Pato's decision d2): the old owner and everyone else with a seat there lose it, open invites and join requests end, the chosen member becomes the owner, and the place goes to their organization, where their own team gets its seats. A pending offer and a Closing go with the old organization. In the same transaction it writes a `place_owner_changes` row with `via` `staff`, who did it, and the credit guests held. A payment on its way answers 409 `in_flight`; pressing it again after it worked answers ok, `already`. The old owner and each person whose seat ended get an email. Once the database has written, the door answers ok whatever happens to the audit row or the emails; a database error answers 500 with a `request_id` and fixed words, never the database's. The new owner now holds the team and the money. Card payments and credit sales pause until the new owner confirms or connects Stripe and signs the Commerce account ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)); the same holds for every other way a place changes owner. Audit action `owner_transfer`. The body is `_shared/business/owner-transfer.ts`; the rules are pinned by `place_transfer_owner.test.sql`.

## Leaving

`{ organization_id, action: "leave" }`, for the caller's own seats. In the console it is **Leave** on the organization's row of Account › Organizations, for an editor or a viewer, and it asks first. `organization_member_set` ends every seat they hold there at once, with `revoked_by` `self`.

- No live seat there → 404 `not_found`.
- The **owner** → 409 `cannot_change_owner`. An owner's row has no Leave: a place leaves through Transfer or Remove on Places, and guest credit is honoured ([Taking a place out](joining-and-handing-over.md#taking-a-place-out)).

Audit action `organization_leave`. After leaving, the console forgets those places in its side menu. The person can be invited again. Mesita staff have no seat and no Leave.

## Mesita staff revoke a seat

Staff revoke through `business-verification-decide` with `{ manager_id, decision: "revoke", successor_id?, note? }`, which only `super_admins` may call. In the apps it is the two-tap Revoke on the owner's row of the Team card shown on the place's **Admin** page, never on the Organization page ([The Team card](the-team-card.md)). `place_verification_decide`, under the lock:

- Revokes the seat, writing the staff member's email in `revoked_by` and the note, if any, on the row.
- When the seat was the **owner's**: promotes `successor_id` if given (it must be a live editor or viewer of the place, else 400 `bad_successor`), otherwise the oldest live editor, else the oldest live viewer; with no member left the place has no owner. All open invites of the place are revoked.
- Writes its own `admin_operator_events` row (`verb` `update`, `source` `business-verification-decide`, `detail` with `decision` `revoke`, the seat, role, successor and how many invites ended).

It answers `{ ok: true, successor_id }`, or 404 when the seat was already gone. A place left with no owner can be claimed again from scratch.

## Deleting a place

Deleting a place in Admin (`admin-place-delete`) archives it through `place_archive` (`_shared/places/place-archive.ts`): under the lock it sets `places.status` to `archived`, revokes every live seat (`revoked_by` `place_archived`) and every open invite, all at one timestamp. An invite accepted at the same moment waits for the lock and then skips the archived place, so a deleted place keeps no seat at all. Running it again on an archived place closes the team again, so a retry finishes the job. What else deletion does is [Closure](../closure/README.md) and [Admins](../admins/README.md).

## The audit row

Every change made from Business leaves one row in `admin_operator_events`, through `recordOrganizationChange`, or `recordTeamChange` for a handover (`_shared/business/team-audit.ts`):

- `verb` `edit`, `outcome` `succeeded`, `actor_user_id`, and `source` the Edge Function's name; a handover also has its `place_id`.
- `detail` `{ action, organization_id, …target }`, where `action` is `organization_role`, `organization_remove`, `organization_leave`, `organization_invite`, `organization_invite_cancel`, `organization_join_accept` or `organization_join_decline`, and the target is the `consumer_id`, `request_id`, `email` or `role` (an invite also records `emailed`). A handover's is `{ action: "owner_transfer", actor_role, manager_id }`.

It is best effort: the row is written after the change, and a failed write never undoes or fails the change. Staff decisions write their own row inside `place_verification_decide` instead, in the same transaction as the decision.
