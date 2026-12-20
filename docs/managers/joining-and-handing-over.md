# Joining, moving a place, taking a place out

Three things move people and places between organizations (MESITA-7447, MESITA-7469). Each waits for the right person: nobody joins without the owner, nobody becomes the owner of a place without accepting, and no place leaves while guests hold credit there. An organization itself never changes hands.

## Asking to join

A place has one owner, and a second person who proves they work there **asks** that owner. They never get a seat from the proof itself.

- **The proof** is the call to the place (Ask to join on "Someone else runs this place", `business-place-code-call` with `join: true`) or a hand check Mesita approves ([What an approval writes](../verifications/approval.md)). While calls are off (`claim_calls_live`) only the hand check works: the test code proves nothing to an owner.
- **The request** is a `place_join_requests` row: `waiting`, then `accepted`, `declined` or, read 30 days after it was made, `expired`. One waits per person and place. After a decline the same person cannot ask for 30 days (`join_declined`), and a place takes 10 new ones in 30 days (`join_limit`).
- **The owner** gets an email with a link to the Organization page, and no accept button in the email. The Requests card shows only what Mesita checked: the Google email, how they proved it, the place and the day. Accept as editor and Accept as viewer give the role at **every** place of the organization, and the dialog says how many that is; Decline gives nothing. Staff can answer too.
- **The person** reads "You asked to join" on the claim and on Places, then the answer. Ask Mesita to check is always there.

## Moving a place to another person

One place at a time, never the organization (Pato, 2026-12-19). **Transfer** ("Move" before MESITA-7548) on a place's row asks for the other person's email and says, in numbered lines, what will happen; `business-organization-place-move` with `offer` stores the email on the place's `organization_places` row and emails both people. Nothing else changes: the owner is still the owner and can `cancel`. Only the owner offers; the row then reads "Offered to ana@example.com", the day they can accept and the day the offer ends, with **Cancel the offer**.

**A place whose guests hold credit cannot be offered** (MESITA-7477, Pato's decision d1): the dialog shows the amount and leads to Remove instead, and the server answers `credit` with `owed_cents` and `currency`. The reason is in the money: a purchase settles on the Stripe account that was connected when it opened, so cash paid to the old owner would leave the new one owing the credit. A purchase still open counts as credit. Premier is paid once by a person and its days stay with the place, so nobody keeps being charged after a move.

The other person signs in to Mesita Business with that email. The organization's page opens with **Offered to you**, and the menu's capsule wears a dot. The server reads the email from their session, never from the request, so only they can `accept` or `decline`.

**Accept opens 24 hours after the offer** (d5), so an owner who was tricked or hurried has a day to cancel; before that the answer is `too_soon` with `opens_at`. The Accept dialog shows the credit guests hold and sends that amount back. If guests bought credit since the offer, the answer is `changed` with the new amount and the dialog asks again; if a payment is open at that moment, `in_flight`.

Accepting (`organization_place_move`, one transaction under the place lock and the sale lock):

- they become the place's owner, and the place goes to their organization, where their team gets its seats;
- the old owner, the old team, every open invite and every request to join at that place end. The old owner keeps no seat;
- a `place_owner_changes` row records who, to whom, and the credit guests held;
- a place whose Commerce is open stops selling credit until the new owner confirms Stripe and signs ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)); guests keep spending what they hold.

Every refusal, its status and what the page does next are in [What each door answers](organization-doors.md).

Accepting twice answers ok both times (`already`), so a double click or a retry never shows an error.

**Emails** (`organization-emails.ts`, each in its reader's saved language): the offer goes to the offered person and a copy to the owner; an accept goes to both and to each person whose seat ended; a decline goes to the owner. The door answers ok as soon as the database has written: a failed email or audit row is logged with the request id and never turns a done move into an error. `offer` answers `email_sent`, and the page says so when it is false.

An offer ends 30 days after it was made (`expired`). An owner makes at most 10 offers in 24 hours (`too_many`). A place that is Closing cannot be offered (`closing`), and starting to take a place out clears its offer. Other refusals: `bad_email`, `yourself` (the email is the owner's own), `no_offer` (cancelled, or not for this person), `not_found`. When the door answers 500 the page reloads before saying anything, because the move may have been written.

**Staff** make a member of the place's team its owner at once, from the place's Admin page (`business-owner-transfer`, [Handing the place over](changing-the-team.md#handing-the-place-over)): for an owner who cannot be reached, or a place whose guests hold credit. It ends the same seats as a move, writes the same record with the amount, and needs no acceptance.

## Taking a place out

**Remove** on a place's row (`business-organization-place-remove`, `close`):

- **Nothing owed and nothing in flight**: it leaves at once. Every seat and invite there ends, the owner's too, so the place has nobody and anyone who works there can claim it.
- **Guests still hold credit**: it is **Closing**. It sells no new credit and takes no new bids, guests spend what they hold, and booked reservations stand. The row says how much is left. **Keep it** (`cancel`) puts everything back. When the balance reaches zero the row offers Remove again; it never leaves by itself.

Once the database has written, the door answers ok whatever happens to the audit row. A 500 from the write says "We could not confirm this. Reload before trying again.", because the place may have left; only a failed read says nothing changed.

An owner cannot get around it by leaving: nobody leaves one place, and `leave` on the organization answers its owner `cannot_change_owner` (409). Staff can remove and keep as the owner can.

Each write leaves an `admin_operator_events` row. The bodies are `organization-place-move.ts`, `organization-place-remove.ts`, `organization-team.ts` and `organization-emails.ts` in `_shared/business/`; the rules are in the database, pinned by `organizations_step_two.test.sql` and `organization_place_move.test.sql`.
