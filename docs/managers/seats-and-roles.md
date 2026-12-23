# Seats and roles

A seat is one live `place_members` row: one person on one place, with a role. This page explains what a seat holds, what the owner, an editor, a viewer and Mesita staff may each do, how the server decides who gets in, and where the list of everyone who runs a place lives.

## The seat

`place_members` has one row per person and place. The columns that matter:

- `place_id`, `consumer_id`: the place and the person. A manager is an ordinary guest account (`consumers`) that signed in to Business with Google.
- `role`: `owner`, `editor` or `viewer` (`place_members_role_check`).
- `method`: how the seat was earned. `phone_code` (the call to the place), `review` (Mesita's hand check), `invite` (the owner's invite). `phone_match` is an older method that nothing writes any more.
- `verified_at`: when the proof was made.
- `expires_at`: always `'infinity'`. A seat never expires; no screen shows an "until" date.
- `revoked_at`, `revoked_by`: set when the seat ends. Only a row with `revoked_at` empty is live.
- `notify`: the member's own phone notification switches for this place (below).

Two unique indexes hold the shape: `place_members_one_owner` allows at most one live owner per place, and `place_members_one_per_guest` allows one live row per person and place. The table is Edge-Function-only: row-level security is on and client roles hold no grants. Every insert, update and delete from an Edge Function goes through `_shared/business/place-managers.ts`; approval, an accepted invite or join request, a leave, a transfer, a removal, a handover and archive write it inside their SQL functions.

`revoked_by` records who ended the seat: the remover's email (or user id) when the owner removes an editor or a viewer, `self` when the member leaves, the staff member's email on a staff revoke, the actor's email or id when a transfer or a removal ends the seat, `place_archived` when the place is deleted, and `expired` on very old rows whose finite end date passed.

## The roles

| | Owner | Editor | Viewer | Mesita staff |
|---|---|---|---|---|
| Open the place in Business | yes | yes | yes | yes, every place |
| Edit the profile and photos | yes | yes | no, it shows read-only | yes |
| See Premier | yes | yes | yes | yes |
| Views, Rewards and Bills | yes | yes | yes | yes |
| Customers, Vouchers, Gifts | yes | yes | no | yes |
| Accept a bid, receive cash | yes | yes | no | yes |
| Buy or stop Premier, payments, Stripe, payouts, balance limit | yes | no | no | yes |
| See the team | yes | yes | yes | yes |
| Invite, change a role, remove (this place's team); answer a request to join; transfer or remove the place | yes | no | no | yes |
| Revoke the owner | no | no | no | yes |
| Leave the place | no, they transfer or remove it | yes | yes | no seat to leave |

`place-access.ts` holds the two tests. `canManage(role)` is the owner column: true for `owner` and `superadmin`. `canEdit(role)` is the editor column: true for everyone but `viewer`. `seatRole` reads a seat's role, and any value it does not know reads as `viewer`, the narrowest, so a new role can never widen access by accident.

An owner-only door answers 403 `owner_only`, "Only the place's owner can do this". The doors that ask it include `business-editor-invite`, `business-member-role-set`, `business-member-remove`, `business-join-request-decide`, `business-place-remove`, `business-owner-transfer` (which then lets only Mesita staff through, 403 `staff_only`), `business-place-payouts-get`, `business-place-advances-list`, `business-payment-set`, `business-payment-onboarding-start`, `business-payment-account-confirm`, `business-payment-dashboard-open` and `business-loyalty-cards-contract-sign`. The balance limit doors (`business-credit-line-request`, `business-credit-line-withdraw`) ask `canManage` too but answer 403 `not_owner`; `business-payments-get` reads it to decide what an editor may see (`canEdit` in its answer).

A door closed to viewers answers 403 `viewer_only` (`viewerRefused`). They are `business-place-update`, `business-place-photo-upload`, `business-place-customers-list`, `business-bid-accept` ("Viewers can't accept a bid.") and `business-cash-receive`; `business-bid-list` answers `can_accept` from `canEdit`. `business-place-monitor-list` splits by list: payments and credits are the owner's, bills are anyone's, vouchers and gifts need `canEdit`. `_shared/business/business-owner-only.test.ts` pins that every one of these doors asks before it does any work. What each of those systems does is in its own folder ([Premier](../premier/README.md), [Stripe Connect](../stripe-connect/README.md), [Balance limit](../credit-lines/README.md), [Bids](../bids/README.md)).

## The gate

Every `business-*` door that touches one place calls `requirePlaceAccess` (`_shared/business/place-access.ts`) before anything else:

1. The caller must already be signed in to Business with Google or an email code; any other session gets 403 `google_only` from `requireBusinessRequest` (`_shared/core/request.ts`). How Business signs in is [Sign-in](../sign-in/README.md).
2. A caller in `super_admins` gets the role `superadmin` and no `manager` row. Their own live seat, when they hold one, is told apart as `seat` (MESITA-7696; null with none): it opens no door, and only decides what is the owner's own page, Settings › Place, which staff who own a place see like any owner.
3. Otherwise the caller's live row for the place decides: `owner`, `editor` or `viewer`.
4. Anyone else gets **404** `not_found`, "Place not found", never 403. A stranger cannot learn from this door whether a place exists or who runs it.

The two reads (staff and seat) start together; a failed seat read is an error only for a caller who is not staff. A failed read answers 500, never a guess.

Hiding a button in an app is never the gate. The web console and the phone draw the owner's controls only when the server says `owner`, and an editor's only when it says `editor`; both apps read any other role as a viewer. A viewer sees the profile with a grey line, "You're a viewer here: you see the profile. The owner or an editor changes it.", and no control answers. The server refuses anyway.

## Each member's own notifications

A member chooses which events reach their phone for this place: a new bid, a voucher sold, a table request, a payout. The switches live on their own seat (`place_members.notify`), default on, and are read and written only through `_shared/business/team-push.ts` (`business-notifications-set` writes, `business-place-get` reads). A sender that pushes to a place's team, such as the bid pushes, reads each live seat's switches with `teamSwitchesFrom` in the same query that finds the seats. Mesita staff without a seat have no switches. The card that flips them is on the Business phone app's Account page, one set of switches written to every seat the person holds (MESITA-7660), not on the website ([Switches](../notifications/switches.md#a-team-members-own-switches)).

## Other things a seat decides

- **The place's live channel.** Only a live member, or staff, can join the place's Realtime topic `place:<id>` ([Realtime](../realtime/README.md)).
- **Closing the guest account.** `consumer-account-delete` refuses a person with any live seat: 409 `runs_a_place`, "This account also runs a place on Mesita Business. Close the place there first." The same Google account signs in to the guest app and Business, so closing it would strand the place.
- **What Business lists.** `business-identity-get` returns every place the caller runs or asked to run, with `state` (`owner`, `pending`, `rejected`) and `role` (`_shared/business/identity.ts`). Account › Your places shows each one as Owner, Editor or Viewer, owners first.

## Admin › Objects › Managers

The admin console's Managers page (`apps/web-admin/src/app/(app)/managers/`) lists everyone with a live seat, grouped by person: name, member number, email and phone, then each place they run with its role, how it was proved and since when. It reads `admin-members-list` (`listManagers` in `_shared/admin/people-list.ts`), super-admin only and read-only. Changes are made on the place's Team card in Business ([The Team card](the-team-card.md)). The console itself is [Admins](../admins/README.md).
