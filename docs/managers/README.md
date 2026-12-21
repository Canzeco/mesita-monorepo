# Managers

Managers are the people who run a place in Mesita Business (business.mesita.ai and the Business side of the phone app). A person runs a place when they hold a live **seat**: a row in `place_members` for that place with `revoked_at` empty. Each seat has a role. A place has at most one **owner**, who runs the team and the place's money, any number of **editors**, who change the profile and work the floor, and any number of **viewers**, who see the place and change nothing. Mesita staff (anyone in `super_admins`) can open every place without a seat.

**A place is owned by a person**, never by a company or a group (MESITA-7554, Pato, 2026-12-20: "solo vamos a tener places, y los places son owned a nivel cuenta personal"). The owner is the owner seat on `place_members`, nothing else. **A team is one place's** ("el team de cada place se pone a nivel place"): each place has its own owner, editors and viewers, and one person can sit on many places with a different role on each. Organizations, which held an owner's places and one team for all of them, existed from MESITA-7443 to MESITA-7554 and were removed; the idea for later is [Organizations](../future/organizations.md).

A seat comes from one of three doors. The first person to prove they run the place becomes its owner, through a call to the place or a hand check by Mesita ([Verifications](../verifications/README.md)). A later proof on a place that already has an owner asks that owner, who accepts or declines ([Joining, transferring, removing](joining-and-handing-over.md)). The owner can also invite editors and viewers by Google email; Mesita emails each a join link, and the invite turns into a seat with its role when that email signs in. A seat never expires. It ends only when someone revokes it: the owner removes a member, the member leaves, Mesita staff revoke it, the place is transferred or removed, or the place is deleted.

An owner **transfers** a place to another person by email, who accepts, or **removes** it from Mesita Business. Mesita staff can hand a place to an editor or a viewer at once. In every change of owner, the old owner and the rest of the old team lose their seats: the new owner brings no team, because a team is the place's.

Every team write goes through an Edge Function that checks the caller's role first (`_shared/business/place-access.ts`) and leaves one audit row. Every change that could race (an invite being accepted, a transfer, a leave, a staff decision, a place being removed or deleted) runs inside one SQL function that takes the same per-place lock, so the rule "one owner per place, never a team without its owner" holds under concurrency.

## Topics

- [Seats and roles](seats-and-roles.md)
- [Invites](invites.md)
- [Changing the team](changing-the-team.md)
- [The Team card](the-team-card.md)
- [Joining, transferring, removing a place](joining-and-handing-over.md)
- [The place doors: what each answers](place-doors.md)
