# Organizations

**State: built, then removed.** Organizations existed from MESITA-7443 (2026-12-18) to MESITA-7554 (2026-12-20). Today a place is owned by a person and each place has its own team ([Managers](../managers/README.md)). This file keeps the idea and what building it taught.

## What it is

An organization is a holder of places, like a personal account or a team account on Expo or Vercel. One person, or one business, owns several places. The organization holds them, with one team for all of them: invite a person once and they work on every place.

It holds nothing else. Each place keeps its own Commerce account, Stripe account, balance limit, credits, Premier plan and profile. Guests never see it.

## The firm decision: no shared credits

**Credit stays per place, even when organizations come back** (Pato, 2026-12-20: "en el futuro no va a haber créditos intersucursal compartidos"). A guest who buys credit at one branch spends it at that branch only. Credit is never pooled across the places of one owner or one organization, never moved between them, and never spent at a sister place. Each place's credit is a debt on that place's own Stripe account and balance limit, and a place can change owner alone. No plan in this file, or any other, may depend on shared credit.

## How it worked when it was built

- **One per person, made by itself.** Everyone had exactly one organization, created the first time it was needed (sign-in, or becoming the owner of a place). Its name was the person's name and the word Organization.
- **Named at sign-up.** For one day the first sign-in asked "Name your organization" on `/welcome` (MESITA-7552).
- **A logo.** An owner could add one; it was drawn in the menu and on its page (MESITA-7537).
- **One team for every place.** An invite seated the person at every place of the organization, with one role (MESITA-7536). Leaving left every place at once.
- **Places moved between people, never organizations.** An organization was never handed over. An owner offered one place to another person, who accepted it into their own organization. An owner could also take a place out, and it went Closing while guests held credit.
- **One page.** `/organizations/<id>` had three boxes: Places, Team and Organization. The menu's top button showed the place over its organization.
- **The data.** `organizations` (name, owner, logo, `named_at`, the offer count) and `organization_places` (which organization held a place, plus its offer and Closing). The team was still the seats on `place_members`, copied to every place by a trigger. The contract migration after `20270207200200_places_without_organizations.sql` drops both tables and every `organization_*` function; git keeps them.

## Why it was removed

Pato, 2026-12-20: "solo vamos a tener places, y los places son owned a nivel cuenta personal", "el team de cada place se pone a nivel place" and "mata la página de organization". A restaurant with one place, which is almost every place today, paid for a layer it did not need: a name to choose, a page between it and its place, and a team that could not differ from place to place.

What it did that still holds moved to the place: Transfer (to another person by email), Remove (Closing while guests hold credit) and requests to join ([Joining, transferring, removing](../managers/joining-and-handing-over.md)).

## What we learned

- **Make it by itself, or not at all.** Asking an owner to name or set up a holder before they reach their place is a step they do not want.
- **One per person is simple and enough** for a personal account. A business with several owners would need more than one, and that was never designed.
- **Move places, never the holder.** Handing over a whole organization would move many places' money at once. Transferring one place at a time, refused while guests hold credit there, kept the money clear.
- **A team for every place at once is a rule, not a default.** Owners with several branches may want a manager at one branch only. **Suggestion:** let a person sit on some places, not force every place.
- **A layer that guests never see must not grow into money.** The guard test `no-organization-layer.test.ts` kept every money and place door from depending on it. Keep that guard if it comes back.

## How to bring it back

**Suggestion**, apart from the credit rule, which is Pato's:

1. Pato decides it, with a Linear issue, for owners who really run several places.
2. Design the holder: personal and team accounts, who can own one, how a person joins one, and whether a team member can be on some places only.
3. Keep the place as the unit of money: credit, Stripe, the balance limit, Premier and Commerce stay per place, and credit is never shared between places.
4. Build it without a naming step and without a page between an owner and a single place.
5. The pull request that ships it moves the facts to `docs/managers/` and deletes this file.
