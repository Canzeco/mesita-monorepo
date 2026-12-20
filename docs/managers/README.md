# Managers

Managers are the people who run a place in Mesita Business (business.mesita.ai and the Business side of the phone app). A person runs a place when they hold a live **seat**: a row in `place_members` for that place with `revoked_at` empty. Each seat has a role. A place has at most one **owner**, who runs the team and the place's money, any number of **editors**, who change the profile and work the floor, and any number of **viewers**, who see the place and change nothing. Mesita staff (anyone in `super_admins`) can open every place without a seat. A seat belongs to one place, and one person can sit on many places. An owner's places sit under an **organization**, a name with one team: its owner adds, changes or removes a person at every place at once ([Organizations](organizations.md)).

A seat comes from one of three doors. The first person to prove they run the place becomes its owner, through a call to the place or a hand check by Mesita ([Verifications](../verifications/README.md)). A later proof on a place that already has an owner asks that owner, who accepts or declines ([Joining, moving a place, taking a place out](joining-and-handing-over.md)). The owner can also invite editors and viewers by Google email; Mesita emails each a join link, and the invite turns into a seat with its role when that email signs in. The owner switches a member between editor and viewer on the organization's page, for every place at once. A seat never expires. It ends only when someone revokes it: the owner removes a member from the organization, the member leaves it, Mesita staff revoke it, or the place is deleted. Mesita staff can hand the place to an editor or a viewer, who becomes the owner while the old owner and the rest of the old team lose their seats.

Every team write goes through an Edge Function that checks the caller's role first (`_shared/business/place-access.ts`) and leaves one audit row. Every change that could race (an invite being accepted, a handover, a leave, a staff decision, a place being deleted) runs inside one SQL function that takes the same per-place lock, so the rule "one owner per place, never a team without its owner" holds under concurrency.

## Topics

- [Organizations](organizations.md)
- [Joining, moving a place, taking a place out](joining-and-handing-over.md)
- [The organization doors: what each answers](organization-doors.md)
- [Seats and roles](seats-and-roles.md)
- [Invites](invites.md)
- [Changing the team](changing-the-team.md)
- [The Team card](the-team-card.md)
