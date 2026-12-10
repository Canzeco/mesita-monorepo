# People

- **consumer** — the guest side, in code and data (`consumers` table, `consumer-*` EFs, `apps/mobile`)
- **guest** — the same person, in copy they read. A warmth word, not an account type
- **visitor** — a person who has not signed in. The guest app shows a visitor three tabs, **Home · Search · Sign**; Pay, Bookings and Me wait for an account. Code says `anonymous`: the guest app gates on `useGate().member`, and the `Viewer` type is in `anonymous-gate.ts`
- **owner** — the person who claimed a place and runs it in the Business Console. One per place; the claim is on Docs › Identity
- **editor** — a person the owner added to the place. Reads and edits the place but cannot manage it: an editor cannot decide money (`owner_only`). Owner and editor are the two `place_members` roles
- **manager** — an owner or an editor, the umbrella word Admin uses (Admin › People › **Managers**; `manager` on the place reads)
- **team** — a place's owner, its editors and the open invites, on the Business Console's Settings (`business-team-get`, `business-member-remove`). Teams are per place; there is no organization above places
- **waiter** — the person at the place who leads Pay Bill on the waiter page. No account and no sign-in: scanning the guest's QR is the key. A waiter has no code and no name in Mesita (MESITA-6304)
- **partner** — a person who brings places to Mesita with one code (Docs › [Referrals](../referrals/README.md); the program is called Referrals on screen). Built behind the flag `genesis_partners`, off in production (MESITA-5797)
- **Mesita staff** — the people on Mesita's side who use the Admin console. Their access is an allowlist (`super_admins`), not a person record; a screen that shows what staff did says "by Mesita", never a staff email
- **administrator** — the same, as the code calls it (`admin-*` EFs, `apps/web-admin`)
