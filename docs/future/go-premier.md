# Mesita Go: Premier

**State: buying with no name is built and closed (`go_premier` off, MESITA-8186); the pass for signed-in owners is next.** First door. Read [Mesita Go](mesita-go.md) first.

Someone opens `/premier` with a place chosen, sees what Premier gives, pays once and the place is Premier for 365 days. It never renews. What Premier is and what it costs is in [Premier](../premier/README.md).

## The screens

1. **What you get.** The place, what Premier gives, the price once for 365 days, and one button to pay.
2. **Stripe's page.**
3. **Done.** The place is Premier until a date, with a link to its page.

Above the button: "Buying as" and the name when a pass worked, otherwise "You are not signed in. You can still buy." (the way back to sign in comes with the pass). No email is asked: Stripe sends the receipt.

## The server

- **With no name:** `consumer-premier-anonymous-start` and `-get`, which mesita.ai uses today. The start also accepts Go's address for that place, to the letter (`isGoPremierUrl`), only from Go's server with its secret and only while `go_premier` is on. Go sends the price on its button; if the server's is another, nothing opens and the page shows the new one ([One-time purchases](../premier/purchases.md#from-mesita-go)).
- **With a pass:** the purchase starts through the same code as the signed-in functions and names the buyer.
- **One open purchase per place.** Go remembers its purchase in a cookie for 2 hours, so closing and opening again resumes it, and a payment made gets its answer even with the door closed. The place's owner, buying in Mesita Business, closes an unpaid purchase someone unnamed left and starts their own. "Someone else is paying" says until when.

## Order of work

1. Go's secret and the visitor's address; Premier with no name. Built.
   Before it opens, Pato sets one long random value as `GO_SERVER_SECRET` in Vercel (`mesita-web-go`) and `GO_SERVER_SECRETS` in Supabase.
2. The pass, and Premier for signed-in owners.
3. The old purchase screens leave Mesita Business, Mesita, app.mesita.ai and mesita.ai, under the rule in [Mesita Go](mesita-go.md). Mesita Business keeps its Premier page: what it includes and the days left.

Premier is the doubtful door in the phone apps, since it is a paid placement shown inside the app. If the store rules refuse it, it is not sold inside that app.

## Checks

A purchase with no name, then a named owner at the same place. Go's return address accepted and a lookalike refused. A closed door starts nothing. A purchase from Mesita Business names the owner.
