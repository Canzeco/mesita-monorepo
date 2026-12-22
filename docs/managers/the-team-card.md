# The Team card

The Team card is where people see and change one place's team (MESITA-7554: a team is the place's). For the owner and Mesita staff it invites, changes a role, removes and cancels. On a place's staff-only **Admin** page it has two more buttons about its owner: Make owner and Revoke. The card only draws; every rule is the server's ([Seats and roles](seats-and-roles.md)).

## Where it lives

| Surface | The team | Admin (staff only) |
|---|---|---|
| Web console | `apps/web-business/src/components/team/TeamCard.tsx`, given a `placeId`, on the place's **Settings › Team** page (`/places/<id>/settings/team`; Settings is the menu row, MESITA-7660) | the same component given a `placeId` and `revokeOwner`, in `places/[id]/admin/page.tsx` |
| Phone | `apps/mobile/business/src/features/business/general/team-card.tsx` on the place's **Settings › Team** page (`screens/settings-screen.tsx`) | the same card with an `ownerAction` in `screens/admin-screen.tsx` |

The card reads `business-team-get` and writes through `business-editor-invite`, `business-member-role-set`, `business-member-remove`, `business-owner-transfer` and, for Revoke, `business-verification-decide` (`components/team/team-api.ts`). The web calls live in `apps/web-business/src/lib/api/team.ts` (Revoke in `lib/api/verifications.ts`), the phone's in `apps/mobile/business/src/features/business/general/api.ts`. The phone app is the website's twin, back in the MVP and catching up before it is released ([the twin](../mobile-app/business-app-later.md), MESITA-7577).

## What it reads

`business-team-get` takes `{ place_id }`. Any member, and staff, may read it. It answers:

- `role`: the caller's role here (`owner`, `editor`, `viewer`, `superadmin`).
- `members`: each live seat with `id`, `name` (from the guest account), `email` (the account's email, read from Auth, since guest rows hold none), `role`, `live`, `expires_at` and `me` (this is the caller). The owner comes first, then editors, then viewers, each oldest first.
- `invites`: the open invites younger than 14 days, each with its `role`, only for the owner and staff ([Invites](invites.md)).

A failed read of members, emails or invites answers 500; the card then shows an inline "didn't load" box with Try again, which reads the team again without reloading the page.

## What it shows

- **The title line** (for those who cannot change the team) says who you are here: the owner, an editor, a viewer ("You are a viewer. The owner and editors make the changes.") or Mesita staff.
- **The owner's row**, then **each member's row**: their initials in a grey disc, the name (your own row adds "· You"), the email when it differs from the name, and the role. For the owner and staff the role on a member's row is a picker, Editor or Viewer; choosing the other one changes it at once. Everyone else sees a role chip (Owner, Editor or Viewer). "Nobody owns this place on Mesita yet." replaces the owner row when there is none.
- **Each open invite** (owner and staff only): dashed initials, the email, "Invited <date> · joins when they sign in with this email", its role chip and an amber Invited chip.
- **The invite line**, for the owner and staff, opened by the card's one button, **Invite**, which becomes Cancel: one field for one or more emails (commas, spaces or new lines between them), the role, and **Send invite** (Send N invites for several). Under it, what the picked role does, Editor ("Edits the profile, sees customers, accepts bids. No money settings.") or Viewer ("Sees the profile, clicks and visits. Changes nothing."), and "The link lasts 14 days."

Send invite sends one invite per email, one after another. The emails that failed stay in the field with their reasons; the rest are sent, and a green line says how many went out ("Invites sent: 2. Each gets an email with a link to join.", or, when an email could not be sent, "Invites saved: 2. Some emails didn't go out; tell them to sign in to Mesita Business with that email."). Role chips read Owner, Editor and Viewer in every language.

## The actions

Only the owner and staff see them, wherever the card is drawn except where it says Admin.

- **Role** on an editor or a viewer: the picker above ([Changing the team](changing-the-team.md#changing-a-role)).
- **Make owner** on an editor or a viewer, on the Admin page only, for staff. It hands over that one place, and a dialog first says what that does: everyone else on the team loses access, and sales stop until the new owner connects Stripe ([Changing the team](changing-the-team.md#handing-the-place-over)). An owner transfers a place from Places instead.
- **Remove** on an editor or a viewer.
- **Resend** on an invite: ends the open invite and sends a new one with the same role, so the 14 days start again and a new email goes out ("New invite on its way to <email>.").
- **Cancel** on an invite.
- **Revoke** on the owner, on the Admin page only, for staff.

Remove, Cancel and Revoke take two taps (on the phone, Make owner too). The first arms the button, which reads "Tap to confirm" and wears its consequence: it turns the destructive colour. A second tap runs it. Leaving the button (blur), Escape or five quiet seconds disarm it. While one action runs, the others are disabled.

The server's refusals show as one line under the card, in the reader's language: `already_invited`, `bad_email`, `bad_role`, `self`, `owner_only`, `cannot_remove_owner`, `cannot_change_owner`, `member_changed`, `not_an_editor`, `in_flight`. Any other failure shows the server's own words.

## After a change

A successful write reads the team again and refreshes the rest of the console: on the web `router.refresh()` re-runs the server render, on the phone the place and identity queries are invalidated. A change therefore reaches every page without a reload.

## Leaving

Leaving is not on the Team card. On the web and the phone it is **Leave** on the place's row on Places, for an editor or a viewer (`components/team/LeavePlace.tsx`); it asks in a confirm dialog ("Leave <place>?"), calls `business-place-leave`, a refusal stays in the dialog, and on success the side menu forgets the place. The rule is in [Changing the team › Leaving](changing-the-team.md#leaving).
