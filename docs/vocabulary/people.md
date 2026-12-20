# People

Who is who. Mesita has guests, the people who run a place, the waiter at the table, and Mesita's own staff. Each has one word in copy and sometimes another in code.

- **consumer** — the guest side, in code and data: the `consumers` table, the `consumer-*` Edge Functions, `apps/mobile`. Never in copy. [Consumers](../consumers/README.md).
- **guest** — the same person, in the copy they read. A warmth word, not an account type.
- **visitor** — a person who has not signed in. The phone app has no guest mode: a visitor sees only its sign-in page (MESITA-6842). The guest web is visitor-only. Code says `anonymous`: the phone gates on `useGate().member`, and the shared rules for what a visitor may call are in `packages/place-profile/src/lib/anonymous-gate.ts`.
- **member** — a signed-in guest, in code (`member`); a "member" read or view counts only signed-in guests.
- **owner** — the person who claimed a place and runs it in Mesita Business. One per place, and always a person: a place is owned at the level of a personal account, never by a company or a group (MESITA-7554). How a claim is proved is in [Verifications](../verifications/README.md).
- **editor** — a person the owner added to the place. An editor reads and edits the place but does not decide money: money calls answer `owner_only`. A **viewer** (MESITA-6944) sees the place and changes nothing. Owner, editor and viewer are the three `place_members` roles.
- **Managers** — owners and editors together, the name of the admin console's page for them (`/managers`). The singular "manager" is not a copy word (the vocabulary ratchet refuses it); say owner or editor. [Managers](../managers/README.md).
- **team** — a place's owner, its editors, its viewers and its open invites, on Mesita Business (`business-team-get`). A team is always one place's (MESITA-7554): a person on two places holds two seats, each with its own role ([Managers](../managers/README.md)).
- **waiter** — the person at the place who leads Pay Bill on the waiter page. No account, no sign-in, no code and no name in Mesita: scanning the guest's QR is the key. [Pay bill](../pay-bill/README.md).
- **partner** — a person who brings places to Mesita with one code; whoever pays Mesita with that code pays 20% less (`PARTNER_DISCOUNT_PERCENT`). The program is called **Referrals** on screen; code keeps `partners`. Behind the `genesis_partners` flag. [Referrals](../referrals/README.md).
- **Mesita staff** — the people on Mesita's side who use the admin console. Their access is an allowlist (`super_admins`), not a person record. A screen that shows what staff did says "by Mesita", never a staff email. Code calls them **administrator** / super-admin (`admin-*` functions, `apps/web-admin`). [Admins](../admins/README.md).
