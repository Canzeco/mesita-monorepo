# Reservations

**Mesita phones the place for the guest.** A guest asks for a table in the phone app, or by calling Mesita Line, with or without an account ([Guest calls in](../voice-agent/guest-calls-in.md)). Mesita's AI voice agent calls the place, gets a yes, a no or other times, and tells the guest in the app, with a push. The guest and the place never call each other: it is always guest → Mesita → place, and place → Mesita → guest. A reservation carries no payment, voucher or reward; it only books a table. Most places in Monterrey take reservations by phone and nothing else, so the phone call is the product.

**The mental model.** A reservation is one ticket (table `reservations`) with one status the guest reads: Pending, Calling, Confirmed, Declined, Cancelled, Expired or Completed. Behind it sit four calls, each with its own state: the booking call to the place, a call to the guest, only when the place cancels a confirmed table, an optional notice to the place (a cancel or a release), and an optional reminder. A minute cron and the voice platform's post-call webhook move those calls forward; every write goes through one door that guards against late or repeated reports. The rule that holds it together is **always moves**: no ticket is left hanging. Every reservation ends Confirmed (then Completed), Declined, Cancelled or Expired, and the guest is told.

**The key words.** The *Reserve page* is where the guest asks. The *cap* is how many tables a guest may request a month: 10 for every guest, every request counted, set on Admin › System › Limits. The *place's side* is one switch and one number in Mesita Business. *a1*, *a2* and *a3* are the three voice agents: a1 calls the place, a2 calls the guest, a3 answers Mesita Line: a place calling in, a guest calling from their account's verified number to book, hear or cancel a table, or anyone else calling to book one. A guest never has to phone Mesita: the app does all of it. The agent introduces itself as "Mesita" and speaks Spanish first. How the agents talk, retry and report is [Voice agent](../voice-agent/README.md); the guest's notification rows and pushes are [Notifications](../notifications/README.md).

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
