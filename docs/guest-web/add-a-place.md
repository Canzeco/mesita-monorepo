# Add a place on the web

Add a place is one of the two things a visitor can finish on mesita.ai without the app (the other is buying Premier for a place, [A place](place.md#the-upgrade-page)): a restaurant, café or bar that is not on Mesita yet can be found, paid for on Stripe Checkout and added, with no account. The place is made with no owner and claimed later from Mesita Business. The server prices everything; the web never sends an amount. It is the `/add` page, which every Add on the site opens (Pato, 2026-12-16, MESITA-7174: "if i click add, directly redirect to add page") and which finds and pays on the page itself (a Referrals pill sits on top of it). A modal of the guest frame, `components/guest/add/AddPlaceDialog.tsx`, waits for the place after Stripe. Both make the calls in `src/lib/api/add-place.ts`.

## The Add page, `/add`

`src/app/(guest)/add/page.tsx` draws `components/guest/create/CreatePage.tsx`. The tab reads "Add a place" and the canonical is `/add`. It is a photo page like Consumers and Businesses: a street of small restaurants, cafés and bars at dusk (`public/guest/create.webp`, a generated picture) fills the window under a white veil (MESITA-7450): nearly solid white at the top, clearing toward the foot, where the street shows. The words are dark, the field and the list are white with a hairline and a thin shadow, and the Add button is pink with dark words. On a phone the word Mesita sits on the photo and the bottom bar shows, Add lit:

- the title "Add a place to Mesita." ("Put" until MESITA-7462) and three numbered steps, a pink disc with a dark number before each (one accent, pink; no wine, MESITA-7454): "Pick any restaurant, café or bar.", "Our AI builds its full page in minutes.", "Mesita users find it and walk in." (`guest.create.steps.*`; they sell, Pato 2026-12-18, MESITA-7385: "you are selling"). The field focuses itself from `lg` only, so a narrower screen opens with its bottom bar; `add/loading.tsx` draws the same page, so the Add tab paints at once;
- one big field ("Type the name of a restaurant, café or bar": Pato, MESITA-7462, the bare list did not say what to type; a phone too narrow for it ends it in an ellipsis; the field is 16px), a plain text field with no browser clear ×, focused on load from `lg`, with a pink **Add** button inside its right end: one white pill at every width, the search glass from `md` only;
- the results, in a white card under the field: autocomplete as the visitor types (250 ms), then a second after the last key `consumer-places-suggest`'s deep mode (autocomplete plus text search, one list) replaces them when it finds as many or more.

(The Referrals pill below is hidden while Referrals is closed.) From `md` all of it sits centred on the photo, the title and the steps centred over the bar, spaced 32px from the Referrals pill to the title, 28px to the steps and 36px to the field. On a phone the Referrals pill stays at the photo's top, and the title, the steps and the field sit as one block in the middle, a pill's height above true centre, under a shade darkest behind the words.

From two letters, 250ms after the last key, the field asks `consumer-places-suggest` for Google places (places only, no addresses); only the newest answer lands. The rows list right under the field, in a white card, with no modal:

- a place Mesita has wears a green **On Mesita** and opens its page;
- a new place wears a black **Add** and opens the pre-checkout, `components/guest/create/CreateDialog.tsx`.

**The pre-checkout** is design B (Pato, MESITA-7463: "better design for this box", "consider mobile narrow design too", "Build B"), one layout at every width in a card up to 520px across: the listing's photo (no credit line) fills the top, 220px tall (190px on a phone), with the name and "kind · address" in white over a dark fade and the close button, white, on the photo; with no photo the band is plum. Under it the price on one line (US$20, "once, no subscription") and what it gives in four lines, each after a pink check: on Mesita in about 2 minutes, built by AI from the web; a full page with photos, hours, reviews and prices; Mesita users find it when they choose where to eat; the owner can claim it and manage its profile, Premier and prepaid sales in Mesita Business (no "free", no "offers"; Spanish says "hacer Claim", never "reclamarlo"). It sells the place only; Premier is sold on the place's own [Upgrade page](../premier/upgrade-page.md) (Pato, 2026-12-17, MESITA-7219). The price is the pricing read's, from `consumer-place-create-anonymous-get`; with no price the box is hidden. Under it, while the read says `partner_codes: true`, **Have a referral code?** in bold over an open field (`CodeField.tsx`, always open), Apply inside its right edge; Enter applies too. The same function checks the code and answers the total with 20% off: the field becomes a green chip with the code, the percent and what the guest saves, and **Remove**, and the box strikes the list price. A refused code turns the field's border red and says why under it. A code typed but not applied is checked when Continue is pressed. `/add?code=<CODE>`, the **Add a place with this code** button on `/r/<CODE>`, opens with the code already applied; a code `/r/<CODE>` or `?code=` left in the browser in the last 30 days is applied the same way (`codeFromLink`). A link's code that the server refuses shows open, with its reason. Last, a 52px black **Add it to Mesita · US$total** (**Continue** with no price) over the Stripe line, which calls `consumer-place-create-anonymous-start` with the code, and opens Checkout in the same tab, returning to `/add`. Stripe's page names the place by its pay button, "Adding {name} to Mesita.", and the payment's description says "Add {name} to Mesita" ([The Stripe catalog](../pricing/stripe-catalog.md)). No sign-in.

Enter picks the first row, or pays for the chosen one. "Searching…" shows while the first answer is out, and "No place by that name. Try another spelling or type the city too." when none comes. The refusals below apply here too, a refusal's message showing in the card. Back from Stripe, the shell's dialog takes over (below).

## Back from Stripe

- **Paid.** Stripe returns to `/add` with `?place_create=<row>`. The dialog removes the parameter, reads "Paid. Adding {name}" and "Its page opens here when it is ready." (guests never read that a place is building: Pato, 2026-12-18, MESITA-7433), and polls `consumer-place-create-anonymous-get` with `row_id` every 3 seconds. When the place is `created`, it opens `/place/<slug>`. A payment that ends `refunded`, `refund_pending`, `expired` or `disputed` reads "This place wasn't added" and "Your payment was refunded or never went through." A failed read simply waits for the next one.
- **Cancelled.** Coming back with `cancel=1` tells the server to end the unpaid Checkout (`cancel: true`) and shows nothing.

Escape or Close leaves at any time.

The look is the frame's modal sheet ([The frame](frame.md#the-modals-look)): a white sheet over a darker blurred window, a bottom sheet on a phone and 460px across from `md`. It opens with a tile: a green check when the place is paid, a red alert when it was not added.

## Refusals and edge cases

- **Charging off.** When the server says adding is free (`paid: false`, or the start answers `free_mode`), the free add needs an account, so `/add` opens the `/consumer-app` page instead.
- **Already added meanwhile.** If the start answers that the place exists, `/add` opens it.
- **Refused.** Any other refusal shows the server's message, else "Couldn't add this place. Try again."
- **How it works underneath.** How the price, the plans and the creation itself work is [Premier](../premier/README.md) and [Creation](../creation/README.md).

## Why these calls skip the gate

The anonymous gate answers a visitor's `consumer-places-suggest` with an empty list, which is what keeps Discover's search field off Google. Add a place needs the real answer, so its three calls go through `invokeAddEF` in `src/lib/api/_invoke.ts`, past the gate, with the publishable key and no session. The server limits anonymous callers per caller. These three, with the Upgrade page's two ([A place](place.md#the-upgrade-page)), are the `WEB_ANONYMOUS_ADD` list that the caller test allows by name ([What the guest web is](overview.md#the-calls)).
