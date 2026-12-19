# Joining, handing over, taking a place out

Three things move people and places between organizations (MESITA-7447, Pato, 2026-12-18). Each waits for the right person: nobody joins without the owner, nobody becomes the owner without accepting, and no place leaves while guests hold credit there.

## Asking to join

A place has one owner, and a second person who proves they work there **asks** that owner. They never get a seat from the proof itself.

- **The proof** is the call to the place (Ask to join on "Someone else runs this place", `business-place-code-call` with `join: true`) or a hand check Mesita approves ([What an approval writes](../verifications/approval.md)). While calls are off (`claim_calls_live`) only the hand check works: the test code proves nothing to an owner.
- **The request** is a `place_join_requests` row: `waiting`, then `accepted`, `declined` or, read 30 days after it was made, `expired`. One waits per person and place. After a decline the same person cannot ask for 30 days (`join_declined`), and a place takes 10 new ones in 30 days (`join_limit`).
- **The owner** gets an email with a link to the Organization page, and no accept button in the email. The Requests card shows only what Mesita checked: the Google email, how they proved it, the place and the day. Accept as editor and Accept as viewer give the role at **every** place of the organization; Decline gives nothing. Staff can answer too.
- **The person** reads "You asked to join" on the claim and on Places, then the answer. They may name a business of their own meanwhile, and Ask Mesita to check is always there.

A place in no organization works the same; accepting then needs its owner to name the business first.

## Handing it over

The whole organization or nothing. **Make owner** on a member's row asks once and says how many places will pause; `business-organization-handover` with `offer` stores it. Nothing else changes: the owner is still the owner and can `cancel`. The member reads the offer in an email and on the Organization page, whose row in the menu wears an Offer box, and may `accept` or `decline`. An offer ends after 30 days, when the person is taken off the team, or when one more place joins the organization: the owner offers it again.

Accepting makes them the owner at every place in one transaction (`organization_handover`), and the old owner stays as an editor. Every open invite stays. Each place whose Commerce is open stops selling credit until the new owner confirms Stripe and signs ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)); guests keep spending what they hold.

**Staff** hand over at once (`assign`), for an owner who cannot be reached. The person must already be on the team, so accept their request or invite them first. `offer` by staff is refused.

Two handovers at once, or a handover and a leaving member, wait for each other: every write takes `organization_lock`, then the place locks in order. Refusals: `not_member`, `no_offer`, `changed`, `owner_only`.

## Taking a place out

**Remove** on a place's row (`business-organization-place-remove`, `close`):

- **Nothing owed and nothing in flight**: it leaves at once. Every seat and invite there ends, the owner's too, so the place has nobody and anyone who works there can claim it.
- **Guests still hold credit**: it is **Closing**. It sells no new credit and takes no new bids, guests spend what they hold, and booked reservations stand. The row says how much is left. **Keep it** (`cancel`) puts everything back. When the balance reaches zero the row offers Remove again; it never leaves by itself.

An owner cannot get around it by leaving: `place_member_leave` answers `take_out` (409) for the owner of a place in an organization. Staff can remove and keep as the owner can.

Each write leaves an `admin_operator_events` row. The bodies are `organization-handover.ts`, `organization-place-remove.ts`, `organization-team.ts` and `organization-emails.ts` in `_shared/business/`; the rules are in the database, pinned by `organizations_step_two.test.sql`.
