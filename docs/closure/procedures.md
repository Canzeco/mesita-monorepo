# Staff procedures

Two closure jobs have no button and are done by staff by hand: sending back credit that one guest gave another at a closed place, and the daily look at places Google disabled. Both follow Pato's rule: do not automate.

## Credit sent to another guest at a closed place

The closure refund pays back a guest's own purchases only ([The closure refund](closure-refund.md)). Credit a guest received from another guest ([Gifts](../gifts/README.md)) is not a purchase of theirs, so it stays on the statement. The rule: **the refund goes to the person who paid**, the sender, never the recipient.

**An open link (not yet taken).** The statement counts it on the sender's row (`open_gift_cents`). Staff ask the sender to take the link back (`consumer-gift-take-back`, from their Wallet): the credit returns to their balance at the place, and Refund on their row then covers it like the rest of their credit. If they cannot, staff leave it on the statement and record it.

**A taken link (the credit is with the recipient).** One gift at a time:

1. **Find the gifts.** On the statement, a recipient row whose Refund answered less than its balance holds credit from someone else. `wallet_gifts` (status `claimed`, the place, the recipient) names each sender and amount; staff ask for that read on the issue, never run it themselves.
2. **Work out the amount.** The sender paid the price, not the bonus. The refund is the gift's amount at the price share of the sender's newest purchase at the place before the gift: gift × price ÷ (price + bonus), rounded down to the cent, never more than that purchase's price not yet refunded. A MX$230 gift from a MX$1,000 + MX$150 voucher refunds MX$200.
3. **Refund the sender.** In the Stripe Dashboard, on the place's connected account, a partial refund of that purchase's charge for the amount. The Connect webhook (`charge.refunded`) records it on the purchase; the credit it cannot take back from the sender (it is with the recipient) is booked uncovered, and the purchase lands on Money issues as under review ([Refunds](../disputes-and-refunds/refunds.md)).
4. **Close the finding.** Mark resolved on Money issues, with a note naming the gift, the recipient and this procedure.
5. **Tell both guests.** The sender: the amount is going back to their card. The recipient: the place closed and the credit they were sent went back to the person who paid for it.
6. **Record it** with the closure record: gift, sender, recipient, amount refunded.

The recipient's credit stays on the ledger and on the statement, at a place that sells nothing and opens no bills. It is not cancelled by hand.

## The daily check of places Google disabled

A place is disabled automatically when Google reports it closed (`CLOSED_TEMPORARILY` or `CLOSED_PERMANENTLY`): the trigger `pulsing_off_disables_the_place` sets `places.status` from `active` to `paused` ([Place states](../atlas/place-states.md)). Google is sometimes wrong, and a disabled place sells nothing and its guests cannot spend there. Re-enabling is always a person's call: Google reporting the place operating again never re-enables it.

Once a day, a staff member:

1. **Lists them.** Admin › Manage › Multiple Places (`/manage-multiple`) › Mesita Search › All places, then State **Disabled** and the pill **yes**. The table shows every place switched off, with its profile states.
2. **Picks Google's.** A row with Pulsing **no** and Deleted **no** was most likely disabled by Google. Pulsing **yes** with Disabled **yes** was switched off by hand and is left alone. Nothing stores which writer disabled a place, so this is a reading, not a fact.
3. **Checks each new one.** Open the place on Google Maps and call or message the owner.
   - Still open (a false positive): select it and press **Enable** on Mesita Edit (`admin-place-listed-set`), or Enable on the place's Admin tab. It stays enabled until Google's status changes again.
   - Closed for a while: leave it disabled; its guests' credit stays valid.
   - Closed for good: follow the checklist in [Closing a place](closure.md) from step 3.
4. **Notes it** on the place's Linear issue, or a new one when it has credit outstanding (its Statement on Credit lines › All places shows the amount).

There is no separate list for this in Admin; the filter above is the list.
