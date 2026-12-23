# Joining, transferring, removing a place

Three things move people and places (MESITA-7447, MESITA-7469, MESITA-7554). Each waits for the right person: nobody joins a place without its owner, nobody becomes the owner of a place without accepting, and no place leaves while its Commerce account is open or owes. Each is about one place.

While a place is being removed (Closing) or offered to another person, it has one row in `place_handovers`: `place_id` (the key), `owner_id` (the owner who started it), `closing_at`, and `move_to_email` with `move_at`. With neither, there is no row. The trigger `place_members_handover` drops the row when the place's owner changes, so an offer or a Closing never outlives the owner who made it. `place_transfer_counts` (`owner_id`, `since`, `offers`) counts an owner's offers for the 10-a-day cap. Both tables are Edge-Function-only.

## Asking to join

A place has one owner, and a second person who proves they work there **asks** that owner. They never get a seat from the proof itself.

- **The proof** is the call to the place (Ask to join on "Someone else runs this place", `business-place-code-call` with `join: true`) or a hand check Mesita approves ([What an approval writes](../verifications/approval.md)). While calls are off (`claim_calls_live`) only the hand check works: the test code proves nothing to an owner.
- **The request** is a `place_join_requests` row: `waiting`, then `accepted`, `declined` or, read 30 days after it was made, `expired`. One waits per person and place. After a decline the same person cannot ask for 30 days (`join_declined`), and a place takes 10 new ones in 30 days (`join_limit`).
- **The owner** gets an email with a link to the Places page, and no accept button in the email. **Requests** on that page shows only what Mesita checked: the Google email, how they proved it, the place and the day. Accept as editor and Accept as viewer seat the person at that place with that role; Decline gives nothing. Mesita staff can answer too. The door is `business-join-request-decide` (`{ request_id, action: "accept" | "decline", role }`), which runs `place_join_decide` under the place lock; an accept emails the person.
- **The person** reads "You asked to join" on the claim and on Places, then the answer. Ask Mesita to check is always there.

## Transferring a place to another person

One place at a time. **Transfer** on the **Transfer this place** row of the place's Settings › Place page (`/places/<id>/settings/place`, the owner only; it was on the Places list until MESITA-7660) asks for the other person's email and says, in numbered lines, what will happen; `business-place-transfer` with `offer` stores the email on the place's `place_handovers` row and emails both people. Nothing else changes: the owner is still the owner and can `cancel`. Only the owner offers; the row then reads "Offered to ana@example.com", the day they can accept and the day the offer ends, with **Cancel the offer**.

**A place whose guests hold credit cannot be offered** (MESITA-7477): the dialog shows the amount and leads to Remove instead, and the server answers `credit` with `owed_cents` and `currency`. The reason is in the money: a purchase settles on the Stripe account that was connected when it opened, so cash paid to the old owner would leave the new one owing the credit. A purchase still open counts as credit. Premier is paid once by a person and its days stay with the place, so nobody keeps being charged after a transfer.

The other person signs in to Mesita Business with that email. The Places page opens with **Offered to you**, and the menu's top button wears a dot (`business-identity-get` answers `offered: true`). The server reads the email from their session, never from the request, so only they can `accept` or `decline`.

**Accept opens 24 hours after the offer**, so an owner who was tricked or hurried has a day to cancel; before that the answer is `too_soon` with `opens_at`. The Accept dialog shows the credit guests hold and sends that amount back. If guests bought credit since the offer, the answer is `changed` with the new amount and the dialog asks again; if a payment is open at that moment, `in_flight`.

Accepting (`place_transfer`, one transaction under the place lock and the sale lock):

- they become the place's owner;
- **every other seat at the place ends**: the old owner's and the whole old team's. The new owner brings no team, because a team is the place's; they invite their own;
- every open invite and every request to join at that place ends;
- a `place_owner_changes` row records who, to whom, and the credit guests held. It can only be added to: an update, a delete and a truncate are refused;
- a place whose Commerce is open stops selling credit until the new owner confirms Stripe and signs ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)); guests keep spending what they hold.

Accepting twice answers ok both times (`already`), so a double click or a retry never shows an error.

**Emails** (`_shared/business/place-emails.ts`, each in its reader's saved language): the offer goes to the offered person and a copy to the owner; an accept goes to both and to each person whose seat ended; a decline goes to the owner. The door answers ok as soon as the database has written: a failed email or audit row is logged with the request id and never turns a done transfer into an error. `offer` answers `email_sent`, and the page says so when it is false.

An offer ends 30 days after it was made (`expired`). An owner makes at most 10 offers in 24 hours (`too_many`). A place that is Closing cannot be offered (`closing`), and starting to remove a place clears its offer. Every refusal, its status and what the page does next are in [The place doors](place-doors.md). When the door answers 500 the page reloads before saying anything, because the transfer may have been written.

**Staff** make a member of the place's team its owner at once, from the place's Admin page (`business-owner-transfer`, [Handing the place over](changing-the-team.md#handing-the-place-over)): for an owner who cannot be reached, or a place whose guests hold credit. It ends the same seats as a transfer, writes the same record with the amount, and needs no acceptance.

## Removing a place

**Commerce first, then Remove** (Pato, 2026-12-22, MESITA-7658). A place and its [Commerce account](../credit-lines/commerce-accounts.md) end apart, and the account ends first: an owner cannot remove a place whose Commerce account is open or still owes.

**Remove** on the **Remove this place** row of the place's Settings › Place page (`business-place-remove` with `{ place_id, action: "close" }`, the owner or Mesita staff; SQL `place_close`):

- **It leaves at once** when the place never had a Commerce account, its account is settled, or its account was opened and never signed and owes nothing; and nothing is in flight. Every seat and invite there ends, the owner's too, so the place has nobody and anyone who works there can claim it.
- **Otherwise it is Closing**: a signed account still open, guests holding credit, a payment in flight, or an ended account that still owes (Payment due, In collection, Clearing). It sells no new credit and takes no new bids, guests spend what they hold, and booked reservations stand. The answer carries `owed_cents`, `currency` and `commerce`, the account's status. **Keep it** (`cancel`) puts everything back. The same Remove (`close`) finishes it once the account is settled; it never leaves by itself.

**What that row, and the place's line on Places, say while it is Closing**, on the web and the phone:

- Guests hold credit: "Guests still hold {amount} and can keep spending it."
- Its account is open, and `commerce_terminate` is off: "To remove this place, end its Commerce account first. Ending isn't open in the app yet: write to support@mesita.ai and Mesita ends it with you."
- Its account is open, and `commerce_terminate` is on: "To remove this place, end its Commerce account first, in Settings › Place.", where the **Terminate account** row is ([Terminate](../business-app/payments.md#terminate)).
- Its account ended and owes: "Its Commerce account ended and still owes. The place leaves once that is paid."

Ending a Commerce account is built and off (`commerce_terminate`, [Terminate](../credit-lines/terminate-a-commerce-account.md)), so today an owner with an open, signed account cannot finish a Remove from the app: the place stays Closing and the row sends them to support@mesita.ai. The line reads the flag from `business-identity-get` (`closingLine`, MESITA-7699), so it corrects itself when the flag turns on. Remove is hidden on that row until the account is settled; Keep it stays.

Once the database has written, the door answers ok whatever happens to the audit row. A 500 from the write says "We could not confirm this. Reload before trying again.", because the place may have left; only a failed read says nothing changed.

An owner cannot get around it by leaving: `business-place-leave` answers its owner `take_out` (409), and the owner removes or transfers the place instead.

Each write leaves an `admin_operator_events` row. The bodies are `place-transfer.ts`, `place-remove.ts`, `join-requests.ts` and `place-emails.ts` in `_shared/business/`; the rules are in the database (migration `20270207200200_places_without_organizations.sql`), pinned by `place_join_and_close.test.sql` and `place_transfer.test.sql`.
