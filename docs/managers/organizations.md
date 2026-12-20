# Organizations

An organization is the folder that holds the places one person owns, with one team for all of them (MESITA-7443, Pato, 2026-12-18: "org is just a layer to hold multiple places"). **Everyone has exactly one, made by itself, and it is never handed over or deleted** (MESITA-7469, Pato, 2026-12-19: "you cannot transfer your personal org"); what moves is a place. It holds nothing else. Every place keeps its own Commerce account, Stripe account, balance limit, credits, Premier plan and profile, and guests never see the organization.

## What it is in the data

- `organizations`: `id`, `name` (1 to 80 characters), `owner_id` (unique: one per person), `created_at`, `updated_at`. `logo` is its logo's public address, or null ([below](#its-logo)). `named_at` is when its name was last saved through `business-organization-set`; null while it carries the name it was made with (MESITA-7552; every organization made before 2026-12-20 counts as named). `move_offers_since` and `move_offers` count the offers its owner made in the current 24 hours.
- `organization_places`: one row per place (`place_id` is the key, so a place is in at most one organization), its `organization_id`, `closing_at` (the owner is taking it out), and `move_to_email` with `move_at` (the owner offered it to that person, who has not answered).
- `place_owner_changes`: the record of every time a place got a new owner, by a move or by Mesita staff: `place_id`, `from_owner`, `to_owner`, `via` (`move` or `staff`), `owed_cents` and `currency` (the credit guests held at that moment), `livemode`, `actor_id`, `created_at`. It is written inside the transaction that changes the owner and can only be added to: an update, a delete and a truncate are refused.
- `place_join_requests`: someone who proved they work at a place and asks its owner to let them in ([Asking to join](joining-and-handing-over.md)).

All four are Edge-Function-only. **There is no members table.** The team is read from the seats of the organization's places (`place_members`, [Seats and roles](seats-and-roles.md)), so access still has one source: a person can open a place only through a live seat on that place. An organization write adds, changes or ends those seats, the same rows for every place at once.

Every place with an owner is in its owner's organization. A place nobody owns is in none, and every reader treats that as normal: nothing about a place, its money or its page asks for one.

## Who does what

- **The owner** (`organizations.owner_id`) may rename it, runs its team and moves or removes its places. They are also the owner on every place in it.
- **An editor or a viewer** has that role at every place, and reads the Organization page without changing it.
- **Mesita staff** can open and change any organization.
- **A stranger** gets 404.

**A team is changed here and nowhere else** (MESITA-7536, Pato, 2026-12-20: "team and permission is decided at the org level, always, never place"). No door invites, changes a role, removes or leaves at one place, and an invite seats the person at every place the organization has on the day they join, so nobody is at some of its places only.

## Made by itself

Nobody names or sets up an organization (MESITA-7469; this reverses the naming step of MESITA-7443). `organization_ensure(person)` makes a person's one organization the first time it is needed and returns it ever after:

- when they open Mesita Business (`business-identity-get`, `business-organization-get`),
- when they become the owner of a place (the trigger below),
- and once for everyone who owned a place before (the migration).

**Its name** is the manager's name and the word Organization: "Patricio Canseco Organization", or "Organización de Patricio Canseco" for a person whose saved language is Spanish. With no name on file it is "My Organization". Its name is the one thing asked (Pato, 2026-12-20, MESITA-7552: "when onboarding, user creating account, ask name of org"): the first sign-in of someone whose organization was never named opens **Name your organization** before anything else, the field holding that name, and Continue saves it ([Sign-in](../business-app/sign-in.md)). After that the owner changes it on the organization's page. Nothing else about it is ever asked.

### Its logo

An organization can have a logo (MESITA-7537, Pato, 2026-12-20). With none, its initials are drawn. The owner, or Mesita staff, adds, changes or removes it on the organization's page, and it saves at once. The page shrinks the image to 512 px on white; the server takes a JPG, PNG or WEBP, checks it as it does a place's photo ([Edition](../edition/safety-checks.md)) and stores it in `place-images` under `organizations/<id>/`. The file it replaces, or a removed one, is deleted. It is drawn whole in a white circle, never cropped, in the menu's capsule, the list of organizations, its own page and Account. Guests never see it.

**Every owned place is in it.** The trigger `place_members_organization` runs when a place gets an owner: it files the place in that owner's organization, and the organization's editors and viewers get the same role there, with notifications off. When the owner of a place changes, by a move, a staff decision or a claim, the place goes to the new owner's organization the same way.

Asking to join, moving a place to another person, and taking a place out are [Joining, moving a place, taking a place out](joining-and-handing-over.md).

## The doors

- `business-organization-get`: with `{ organization_id }` the page (name, your role, places, team, open invites, requests, and `offers`: places offered to you, on your own page); with none, your own, made now if you had none.
- `business-organization-set`: `{ organization_id, name }` renames it, and `{ organization_id, logo: null }` removes its logo. Refusals: `bad_name`, `bad_logo`, `owner_only`, `not_found`.
- `business-organization-logo-upload`: a form with `organization_id` and `file` sets its logo. Refusals: `owner_only`, `not_found`, `not_a_photo`, `photo_too_large`, `photo_refused`, `photo_check_unavailable`.
- `business-organization-team-set`: `{ organization_id, action }`, where `action` is `role`, `remove`, `invite` or `cancel`, at every place at once, `leave` (an editor or a viewer, their own seat everywhere), or `accept` (`request_id`, `role`) and `decline` (`request_id`) for a request to join. Refusals: `owner_only`, `self`, `no_places`, `cannot_change_owner`, `already_member`, `already_invited`, `changed`.
- `business-organization-place-move`, `business-organization-place-remove`: [the other page](joining-and-handing-over.md).
- `business-identity-get` adds `organizations` (`{ id, name, logo, owner, offered, named }`; `offered` on your own while someone offers you a place; `named` false until its name is saved, MESITA-7552) and each place's `organization_id` and `join`.
- `admin-organizations-list`: every organization, for Admin.

[What each door answers](organization-doors.md) lists every refusal, the numbers and the weekly check. The logic is in `_shared/business/organizations.ts` (reads), `organization-save.ts` (the name and removing the logo, the table's one writer in TypeScript), `organization-logo.ts` (the upload), `organization-team.ts` and `organization-place-move.ts`. Each write leaves an `admin_operator_events` row.

An invite is one `place_invites` row per place and one email. Signing in takes them all and seats the person at every place, one added since included ([Invites](invites.md#accepting)).

## What Pato decided (2026-12-19)

1. An owner cannot move a place while guests hold credit there: they remove it, or Mesita staff transfer it.
2. A staff transfer ends the old owner's and the old team's seats, like a move.
3. Joining gives a seat at every place of the organization, and Accept says how many.
4. The Organization page stays for an owner with one place.
5. An offer can be accepted only 24 hours after it was made.

## Developer API (on hold)

There is none, and nothing here may assume one. When it comes, a key belongs to an organization and these hold:

- The places it reaches are read from `organization_places` on every request, never stored on the key or cached, so a place that moves or is removed is out of the old key's reach at once.
- Every write by a key is audited with the place id and the key.
- Errors follow RFC 9457 (`application/problem+json`), with the codes of [the doors](organization-doors.md).

## In the console

- **The menu**: one button on top names the place in use over its organization, two rows, and opens the organization's page (MESITA-7548). Account lists your organizations too ([the menu](../business-app/overview.md)).
- **`/organizations/<id>`** is one page for an organization and its places, with no subpages (Pato, 2026-12-20, MESITA-7548: "no subpages", "cleaner, more modular"; three pills before). Its header is the organization: logo or initials, name, "Your organization" or your role, how many places and people. Under it, three modules, each a white box with its title, its count, one button and a table: **Places** (**Add a place**; its places and what waits for an answer: [Places](../business-app/finding-and-adding-a-place.md#places)); **Team** (**Invite**, which opens the invite line inside; its people and open invites: [The Team card](the-team-card.md)); **Organization** (**Edit**, which opens its logo and name; the organizations you are in, each with who you are there, its places, and In use or Switch; a row opens that one). Above them, only when there is one: **Offered to you**, places someone wants to transfer to you, and, over Team, **Requests**, who asks to join. Nobody creates an organization: everyone has exactly one of their own, made for them, and an invitation adds a row ("yours is yours"). Opening the page moves the menu's place to one of its places.
- **`/organizations`** opens your own. **`/places`** opens your own too, or, when yours holds no place and you run places in someone else's, that one; it keeps the query.
- **Its places** are the Places module, where the owner transfers and removes them; Mesita staff get Remove.

## In Admin

Objects › Organizations (`/organizations`) lists every one: name, the owner's email, its places, its members and since when. A name opens the same page in Mesita Business, where staff have the owner's controls.
