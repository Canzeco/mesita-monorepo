# Add a place on the web

Add a place is the one thing a visitor can finish on mesita.ai without the app: a restaurant, café or bar that is not on Mesita yet can be found, paid for on Stripe Checkout and added, with no account. The place is made with no owner and claimed later from Mesita Business. The server prices everything; the web never sends an amount. It is a modal of the guest frame, `components/guest/add/AddPlaceDialog.tsx`, and its calls are `src/lib/api/add-place.ts`.

## Where it opens

`openAddPlace()` (`add/open-add-place.ts`) fires a window event the one dialog in the shell listens to. It is opened from:

- `/business`: the hero's **Add your place** button;
- `/app`: the hot-pink **Add your place** tile;
- Discover on a phone: the carousel's Add card in an area with no places;
- the card grid behind a pasted place: the **Your place** tile.

It is not in the side menu.

## The steps

1. **Find.** "Add a place to Mesita", the line "Find it, pay once, and an AI builds its profile from the web.", and a field for the place's name. From two letters, 250ms after the last key, it asks `consumer-places-suggest` for Google places matching the words (cities left out); only the newest answer lands. A row Mesita already has is marked **On Mesita**.
2. **Already on Mesita.** Picking a marked row shows "{name} is on Mesita" with **Open its page** (the place) and Back.
3. **Pay.** Picking a new place reads the price from `consumer-place-create-anonymous-get`. The step reads "Add {name}", says the guest pays on Stripe's own page and gets the receipt by email, and offers **Continue · US$X**. Continue calls `consumer-place-create-anonymous-start` with the Google place id, the name and the page to return to; the answer's Checkout address opens in the same tab.
4. **Back from Stripe.** Stripe returns to the page Add a place was opened from with `?place_create=<row>`. The dialog removes the parameter, reads "Paid. Adding {name}" and "An AI is building its profile from the web. Its page opens here when it is ready.", and polls `consumer-place-create-anonymous-get` with `row_id` every 2.5 seconds. When the place is `created`, it opens `/place/<slug>`. A payment that ends `refunded`, `refund_pending`, `expired` or `disputed` reads "This place wasn't added" and "Your payment was refunded or never went through." A failed read simply waits for the next one.
5. **Cancelled.** Coming back with `cancel=1` tells the server to end the unpaid Checkout (`cancel: true`) and shows nothing.

Escape or Close leaves at any step.

## Refusals and edge cases

- **Charging off.** When the server says adding is free (`paid: false`, or the start answers `free_mode`), the free add needs an account, so the dialog opens the `/app` page instead.
- **Already added meanwhile.** If the start answers that the place exists, the dialog opens it.
- **Refused.** Any other refusal shows the server's message, else "Couldn't add this place. Try again."
- **Only the place.** The web cannot buy a Premier plan or use a referral code here: the anonymous doors refuse both. How the price, the plans and the creation itself work is [Premier](../premier/README.md) and [Creation](../creation/README.md).

## Why these calls skip the gate

The anonymous gate answers a visitor's `consumer-places-suggest` with an empty list, which is what keeps Discover's search field off Google. Add a place needs the real answer, so its three calls go through `invokeAddEF` in `src/lib/api/_invoke.ts`, past the gate, with the publishable key and no session. The server limits anonymous callers per caller. These three are the `WEB_ANONYMOUS_ADD` list that the caller test allows by name ([What the guest web is](overview.md#the-calls)).
