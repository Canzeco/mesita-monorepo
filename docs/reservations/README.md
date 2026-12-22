# Reservations

**Mesita phones the place for the guest.** A guest asks for a table in the phone app. Mesita's AI voice agent calls the place, gets a yes, a no or other times, and tells the guest in the app, with a push. The guest and the place never call each other: it is always guest → Mesita → place, and place → Mesita → guest. A reservation carries no payment, voucher or reward; it only books a table. Most places in Monterrey take reservations by phone and nothing else, so the phone call is the product.

**The mental model.** A reservation is one ticket (table `reservations`) with one status the guest reads: Pending, Calling, Confirmed, Declined, Cancelled, Expired or Completed. Behind it sit two calls, each with its own state: the booking call to the place and an optional notice to the place (a cancel or a release). Mesita never calls the guest ([Calls to guests](../future/guest-calls.md)). A minute cron and the voice platform's post-call webhook move those calls forward; every write goes through one door that guards against late or repeated reports. The rule that holds it together is **always moves**: no ticket is left hanging. Every reservation ends Confirmed (then Completed), Declined, Cancelled or Expired, and the guest is told.

**The key words.** The *Reserve page* is where the guest asks. The *cap* is how many tables a guest may request a month: 10 for every guest, every request counted, set on Admin › Settings › Reservations. The *place's side* is one switch and one number in Mesita Business. *a1* and *a3* are the two voice agents: a1 calls the place, a3 answers a place calling in (a2, which called guests, was removed). A guest never has to phone Mesita: the app does all of it. The agent introduces itself as "Mesita" and speaks Spanish first. How the agents talk, retry and report is [Voice agent](../voice-agent/README.md); the guest's notification rows and pushes are [Notifications](../notifications/README.md).

## Topics

- [The guest's side](guest-side.md)
- [The Reserve page](reserve-page.md)
- [The monthly cap and cancels](reservation-cap.md)
- [The calendar feed](calendar-feed.md)
- [The place's side: one switch, one number](place-side.md)
- [The reservation ticket](ticket.md)
- [Always moves](always-moves.md)
- [The paths, end to end](paths-end-to-end.md)
- [Place notes](place-notes.md)
- [Admin and testing](admin-and-testing.md)
- [Not built](not-built.md)

## Hidden by Capabilities

Admin › Capabilities › Reservations off hides what starts a new reservation ([Capabilities](../admins/capabilities.md), MESITA-7700): no Reserve button on a card, a place or mesita.ai, no reserve page, no Book again, and in the Business app no Activity › Reservations and no reservations box on Profile. `consumer-reservation-create` answers 404 `not_available`. Everything else keeps running: a reservation already made stays on the guest's phone and is still called, confirmed, changed and cancelled; Memo books no new table; and the switch back on shows everything again.
