# The Team card

The Team card is where people see and change a place's team. It sits on the place's **General** page in Mesita Business, and again on the staff-only **Admin** page with one extra button, Revoke on the owner. The phone's Business side draws the same card on the same two pages. The card only draws; every rule is the server's ([Seats and roles](seats-and-roles.md)).

## Where it lives

| Surface | General | Admin (staff only) |
|---|---|---|
| Web console | `apps/web-business/src/components/team/TeamCard.tsx`, placed by `places/[id]/settings/SettingsSection.tsx` (anchor `#settings`) | the same component with `revokeOwner`, in `places/[id]/admin/page.tsx` |
| Phone | `apps/mobile/src/features/business/general/team-card.tsx` in `screens/general-screen.tsx` | the same card with an `ownerAction` in `screens/admin-screen.tsx` |

Both read `business-team-get` and write through `business-editor-invite`, `business-member-remove`, `business-owner-transfer` and, for Revoke, `business-verification-decide`. The web calls live in `apps/web-business/src/lib/business-api.ts`, the phone's in `apps/mobile/src/features/business/general/api.ts`.

## What it reads

`business-team-get` takes `{ place_id }`. Any member, and staff, may read it. It answers:

- `role`: the caller's role here (`owner`, `editor`, `superadmin`).
- `members`: each live seat with `id`, `name` (from the guest account), `email` (the Google email, read from Auth, since guest rows hold none), `role`, `live`, `expires_at` and `me` (this is the caller). The owner comes first, then editors oldest first.
- `invites`: the open invites younger than 14 days, only for the owner and staff ([Invites](invites.md)).

A failed read of members, emails or invites answers 500; the card then shows an inline "didn't load" box with Try again, which reads the team again without reloading the page.

## What it shows

- **The title line** says who you are here: "You are the owner. Editors change the profile; you also run the team.", "You are an editor. You change the profile; the owner runs the team.", or "Mesita staff. …".
- **The owner's row**, then **each editor's row**: an initial in a grey disc, the name (your own row adds "· You"), the email when it differs from the name, and a role chip (Owner or Editor). "Nobody owns this place on Mesita yet." replaces the owner row when there is none.
- **Each open invite** (owner and staff only): the email, "Invited <date>" and an amber Invited chip.
- **The Editors row** closes the card: "None yet." or the number of editors and invites, and for the owner an **Invite editor** link that opens one email field ("Their Google email") with Invite and Cancel. Escape closes it.

## The actions

Only the owner and staff see them.

- **Make owner** on an editor: hands the place over ([Changing the team](changing-the-team.md)).
- **Remove** on an editor.
- **Cancel** on an invite.
- **Revoke** on the owner, on the Admin page only, for staff.

Each takes two taps. The first arms the button, which reads "Tap to confirm" and wears its consequence: Remove, Cancel and Revoke turn the destructive colour, Make owner turns the owner's main-action colour. A second tap runs it. Leaving the button (blur), Escape or five quiet seconds disarm it. While one action runs, the others are disabled.

The server's refusals show as one line under the card, in the reader's language: `already_invited`, `bad_email`, `self`, `owner_only`, `cannot_remove_owner`, `not_an_editor`. Any other failure shows the server's own words.

## After a change

A successful write reads the team again and refreshes the rest of the console: on the web `router.refresh()` re-runs the server render, on the phone the place and identity queries are invalidated. A handover therefore reaches every page at once: the old owner's menus and cards switch to an editor's view without a reload.

## Leave place

Leaving is not on the Team card. It is its own card at the foot of General ("Leave place", in the destructive colour), shown to anyone with a seat and hidden from staff. It asks in a confirm dialog ("Leave this place?"); an owner with other members gets "Make an editor the owner before you leave." inside the dialog. On success the side menu forgets the place and the console goes to Places. Code: `places/[id]/settings/LeavePlace.tsx` on the web, `LeaveCard` in `screens/general-screen.tsx` on the phone. The rule is in [Changing the team › Leaving](changing-the-team.md#leaving).
