# Joining, moving a place, taking a place out

Three things move people and places between organizations (MESITA-7447, MESITA-7469). Each waits for the right person: nobody joins without the owner, nobody becomes the owner of a place without accepting, and no place leaves while guests hold credit there. An organization itself never changes hands.

## Asking to join

A place has one owner, and a second person who proves they work there **asks** that owner. They never get a seat from the proof itself.

- **The proof** is the call to the place (Ask to join on "Someone else runs this place", `business-place-code-call` with `join: true`) or a hand check Mesita approves ([What an approval writes](../verifications/approval.md)). While calls are off (`claim_calls_live`) only the hand check works: the test code proves nothing to an owner.
- **The request** is a `place_join_requests` row: `waiting`, then `accepted`, `declined` or, read 30 days after it was made, `expired`. One waits per person and place. After a decline the same person cannot ask for 30 days (`join_declined`), and a place takes 10 new ones in 30 days (`join_limit`).
- **The owner** gets an email with a link to the Organization page, and no accept button in the email. The Requests card shows only what Mesita checked: the Google email, how they proved it, the place and the day. Accept as editor and Accept as viewer give the role at **every** place of the organization; Decline gives nothing. Staff can answer too.
- **The person** reads "You asked to join" on the claim and on Places, then the answer. Ask Mesita to check is always there.

## Moving a place to another person

One place at a time, never the organization (Pato, 2026-12-19). **Move** on a place's row asks for the other person's email and says, in three numbered lines, what will happen; `business-organization-place-move` with `offer` stores the email on the place's `organization_places` row and sends them an email. Nothing else changes: the owner is still the owner and can `cancel`. Only the owner offers; the row then reads "Offered to ana@example.com" with **Cancel the offer**.

The other person signs in to Mesita Business with that email. Their own Organization page opens with **Offered to you**, and its row in the menu wears an Offer box. The server reads the email from their session, never from the request, so only they can `accept` or `decline`.

Accepting (`organization_place_move`, one transaction under the place lock):

- they become the place's owner, and the place goes to their organization, where their team gets its seats;
- the old owner, the old team, every open invite and every request to join at that place end. The old owner keeps no seat;
- a place whose Commerce is open stops selling credit until the new owner confirms Stripe and signs ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)); guests keep spending what they hold.

An offer ends 30 days after it was made. A place that is Closing cannot be offered (`closing`), and starting to take a place out clears its offer. Other refusals: `bad_email`, `yourself` (the email is the owner's own), `no_offer` (cancelled, ended, or not for this person), `not_found`.

**Staff** move a place at once from Admin (`business-owner-transfer`), for an owner who cannot be reached.

## Taking a place out

**Remove** on a place's row (`business-organization-place-remove`, `close`):

- **Nothing owed and nothing in flight**: it leaves at once. Every seat and invite there ends, the owner's too, so the place has nobody and anyone who works there can claim it.
- **Guests still hold credit**: it is **Closing**. It sells no new credit and takes no new bids, guests spend what they hold, and booked reservations stand. The row says how much is left. **Keep it** (`cancel`) puts everything back. When the balance reaches zero the row offers Remove again; it never leaves by itself.

An owner cannot get around it by leaving: `place_member_leave` answers `take_out` (409) for the owner of a place in an organization. Staff can remove and keep as the owner can.

Each write leaves an `admin_operator_events` row. The bodies are `organization-place-move.ts`, `organization-place-remove.ts`, `organization-team.ts` and `organization-emails.ts` in `_shared/business/`; the rules are in the database, pinned by `organizations_step_two.test.sql`.
