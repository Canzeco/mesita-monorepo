# Organizations

An organization is a business's name over the places one owner runs, with one team for all of them (MESITA-7443, Pato, 2026-12-18: "org is just a layer to hold multiple places"). It holds nothing else. Every place keeps its own Commerce account, Stripe account, balance limit, credits, Premier plan and profile, and guests never see the organization.

## What it is in the data

- `organizations`: `id`, `name` (1 to 80 characters), `owner_id`, `logo_url`, `handover_to` and `handover_at` (an offer nobody has answered), `created_at`, `updated_at`.
- `organization_places`: one row per place (`place_id` is the key, so a place is in at most one organization), its `organization_id` and `closing_at` (the owner is taking it out).
- `place_join_requests`: someone who proved they work at a place and asks its owner to let them in ([Asking to join](joining-and-handing-over.md)).

All three are Edge-Function-only. **There is no members table.** The team is read from the seats of the organization's places (`place_members`, [Seats and roles](seats-and-roles.md)), so access still has one source: a person can open a place only through a live seat on that place. An organization write adds, changes or ends those seats, the same rows for every place at once.

A place may be in no organization. Every reader treats that as normal: nothing about a place, its money or its page asks for one.

## Who does what

- **The owner** (`organizations.owner_id`) names it, puts places in it and runs its team. They are also the owner on every place in it.
- **An editor or a viewer** has that role at every place, and reads the Organization page without changing it.
- **Mesita staff** can open and change any organization.
- **A stranger** gets 404.

A person who joined one place before the organization existed, or through a place's own claim, may sit on some of its places only. The page says "At 1 of 3 places." on their row, with **Give every place**.

## The naming step

No organization is ever made by itself (Pato: "no me gusta que la organización se cree sola"). `OrganizationSetup` (`apps/web-business/src/components/organization/`) asks, and `BusinessShell` shows it in place of the page, the menu still there, when the caller is not staff and either:

- **has no place and no organization** (a new account): "What is your organization called?", then Places. The console says organization, never business (Pato, 2026-12-18, MESITA-7453), and the step is full width like every page. A line tells an invited person to sign in with the email that got the invite.
- **owns a place that is in no organization**: the name (filled in with the place's when there is one place), which places are in it, and who will reach all of them.
- **owns a new place and already has an organization, and the place did not join by itself** (below): which organization it belongs to.

A place left unticked is asked about again on its own: two businesses of one owner. Account and a team invite's page are never blocked, an editor or a viewer is never asked, and when the server's answer carries no `organizations` (an older build, a failed read) nothing is asked.

**Consent.** Joining a team together can give a person places they could not open. The step lists everyone but the owner with "Today at 1 of 3 places. Will also reach 2 more.", a role or Remove for each, and a box to tick before Continue whenever anyone gains a place. The role offered first is the weakest one they hold. Nothing is written before Continue, and `organization_save` refuses with `changed` when the people on those places are no longer the people the owner saw; the step then reads the team again.

**A new place joins by itself** in one case: its owner has exactly one organization and nobody else has a seat on the place. The trigger `place_members_organization` adds it, and the organization's editors and viewers get their seats there. The same trigger takes a place out of the organization when its owner changes.

Asking to join, handing a whole organization over, and taking a place out are [Joining, handing over, taking a place out](joining-and-handing-over.md).

## The doors

- `business-organization-get`: with `{ organization_id }` the page (name, your role, places, team, open invites); with none, what the naming step needs.
- `business-organization-set`: `{ organization_id?, name, place_ids?, people? }` (or `{ organization_id, delete: true }` for an empty one, 409 `has_places` otherwise) creates or renames one, adds places and settles the people, in one transaction (`organization_save`). Refusals: `bad_name`, `bad_people`, `owner_only`, `changed`, `not_yours`, `taken`, `too_many`.
- `business-organization-team-set`: `{ organization_id, action }`, where `action` is `role`, `remove`, `invite` or `cancel`, at every place at once, or `accept` (`request_id`, `role`) and `decline` (`request_id`) for a request to join. Refusals: `owner_only`, `self`, `no_places`, `cannot_change_owner`, `already_member`, `already_invited`, `changed`.
- `business-organization-handover`, `business-organization-place-remove`: [the other page](joining-and-handing-over.md).
- `business-organization-logo-set`: the logo, as a form (`organization_id` and `file`; no file takes it away). JPEG, PNG or WebP; owner or staff. The console no longer calls it: an organization is drawn by its initials (Pato, 2026-12-18, MESITA-7453: "organization should not even have logo").
- `business-identity-get` adds `organizations` (`{ id, name, owner, logo_url, offered }`) and each place's `organization_id` and `join`.
- `admin-organizations-list`: every organization, for Admin.

The logic is in `_shared/business/organizations.ts` (reads), `organization-save.ts` and `organization-team.ts`. Each write leaves an `admin_operator_events` row.

An invite is one `place_invites` row per place and one email. Accepting is unchanged ([Invites](invites.md)): each row becomes a seat at sign-in.

## In the console

- **The menu**: the switcher's second line says the organization's name, and an Organization row in the switcher's list, after Add a place, opens its page (MESITA-7466). With two or more, Account lists them ([the menu](../business-app/overview.md)).
- **`/organizations/<id>`**: an offer waiting for an answer, then in Pato's order (MESITA-7453) the Organization card (the name with Change, and Language), the places with Open, Remove and Add a place, the requests to join and the Team card ([The Team card](the-team-card.md)). With no place left it stays, empty, and its owner may delete it. Opening it moves the menu's place to one of its places.
- **`/organizations`**: the naming step by itself.

## In Admin

Objects › Organizations (`/organizations`) lists every one: name, the owner's email, its places, its members and since when. A name opens the same page in Mesita Business, where staff have the owner's controls.
