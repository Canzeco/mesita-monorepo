# The Team card

The Team card is where people see and change a team. On the **Organization** page it is the organization's one team, the same at every place ([Organizations](organizations.md)). On a place's staff-only **Admin** page it is that place's team, with two more buttons: Make owner and Revoke. The deprecated phone app draws a place's team on General and Admin. The card only draws; every rule is the server's ([Seats and roles](seats-and-roles.md)).

## Where it lives

| Surface | The team | Admin (staff only) |
|---|---|---|
| Web console | `apps/web-business/src/components/team/TeamCard.tsx`, given an `organizationId` by `organizations/[id]/page.tsx` | the same component given a `placeId` and `revokeOwner`, in `places/[id]/admin/page.tsx` |
| Phone | `apps/mobile/business/src/features/business/general/team-card.tsx` in `screens/general-screen.tsx` | the same card with an `ownerAction` in `screens/admin-screen.tsx` |

The website's card calls one of two sets of doors, chosen in `components/team/team-api.ts`: the organization's (`business-organization-get`, `business-organization-team-set`) or a place's. The place's, and the phone's, read `business-team-get` and write through `business-editor-invite`, `business-member-role-set`, `business-member-remove`, `business-owner-transfer` and, for Revoke, `business-verification-decide`. The web calls live in `apps/web-business/src/lib/api/team.ts` (Revoke in `lib/api/verifications.ts`), the phone's in `apps/mobile/business/src/features/business/general/api.ts`.

## What it reads

`business-team-get` takes `{ place_id }`. Any member, and staff, may read it. It answers:

- `role`: the caller's role here (`owner`, `editor`, `viewer`, `superadmin`).
- `members`: each live seat with `id`, `name` (from the guest account), `email` (the Google email, read from Auth, since guest rows hold none), `role`, `live`, `expires_at` and `me` (this is the caller). The owner comes first, then editors, then viewers, each oldest first.
- `invites`: the open invites younger than 14 days, each with its `role`, only for the owner and staff ([Invites](invites.md)).

A failed read of members, emails or invites answers 500; the card then shows an inline "didn't load" box with Try again, which reads the team again without reloading the page.

## What it shows

- **The title line** says who you are here: the owner, an editor, a viewer ("You are a viewer. The owner and editors make the changes.") or Mesita staff.
- **The owner's row**, then **each member's row**: an initial in a grey disc, the name (your own row adds "· You"), the email when it differs from the name, and the role. For the owner and staff the role on a member's row is a picker, Editor or Viewer; choosing the other one changes it at once. Everyone else sees a role chip (Owner, Editor or Viewer). On the Organization page a person who is not at every place reads "At 1 of 3 places." under their email. "Nobody owns this place on Mesita yet." replaces the owner row when there is none.
- **Each open invite** (owner and staff only): a dashed initial, the email, "Invited <date> · joins when they sign in with Google", its role chip and an amber Invited chip.
- **The Members row** closes the card: "Only the owner so far." or "N besides the owner, invites included.", and for the owner and staff an **Add member** link. It opens one field for one or more Google emails (commas, spaces or new lines between them), two role cards, Editor ("Edits the profile, sees customers, accepts bids. No money settings.") and Viewer ("Sees the profile, clicks and visits. Changes nothing."), "The link lasts 14 days.", and Send invite (Send N invites for several) with Cancel. Escape closes it.

Add member sends one invite per email, one after another. The emails that failed stay in the field with their reasons; the rest are sent, and a green line says how many went out ("Invites sent: 2. Each gets an email with a link to join.", or, when an email could not be sent, "Invites saved: 2. Some emails didn't go out; tell them to sign in to Mesita Business with that email."). Role chips read Owner, Editor and Viewer in every language.

## The actions

Only the owner and staff see them.

- **Role** on an editor or a viewer: the picker above (`business-member-role-set`, [Changing the team](changing-the-team.md#changing-a-role)).
- **Give every place** on the Organization page, for a person at only some places: their role, everywhere.
- **Make owner** on an editor or a viewer. On the Organization page it opens a dialog and offers them the whole organization, or gives it at once when staff press it ([Handing it over](joining-and-handing-over.md#handing-it-over)). On Admin it hands over that one place ([Changing the team](changing-the-team.md)).
- **Remove** on an editor or a viewer.
- **Resend** on an invite: ends the open invite and sends a new one with the same role, so the 14 days start again and a new email goes out ("New invite on its way to <email>.").
- **Cancel** on an invite.
- **Revoke** on the owner, on the Admin page only, for staff.

Make owner on Admin, Remove, Cancel and Revoke take two taps. The first arms the button, which reads "Tap to confirm" and wears its consequence: Remove, Cancel and Revoke turn the destructive colour, Make owner turns the owner's main-action colour. A second tap runs it. Leaving the button (blur), Escape or five quiet seconds disarm it. While one action runs, the others are disabled.

The server's refusals show as one line under the card, in the reader's language: `already_invited`, `bad_email`, `bad_role`, `self`, `owner_only`, `cannot_remove_owner`, `cannot_change_owner`, `member_changed`, `not_an_editor`, `already_member`, `changed`, `not_member`. Any other failure shows the server's own words.

## After a change

A successful write reads the team again and refreshes the rest of the console: on the web `router.refresh()` re-runs the server render, on the phone the place and identity queries are invalidated. A change therefore reaches every page without a reload.

## Leave place

Leaving is not on the Team card. On the web it is **Leave** on the organization's row of Account › Your organizations, for an editor or a viewer (`components/team/LeavePlace.tsx`, MESITA-7453); it asks in a confirm dialog ("Leave <name>?"), leaves every place of it one after another, a refusal stays in the dialog, and on success the side menu forgets the places. On the phone it is `LeaveCard` in `screens/general-screen.tsx`. The rule is in [Changing the team › Leaving](changing-the-team.md#leaving).
