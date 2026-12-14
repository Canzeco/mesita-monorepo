# Add a place on the web

Add a place is one of the two things a visitor can finish on mesita.ai without the app (the other is buying Premier for a place, [A place](place.md#the-upgrade-page)): a restaurant, café or bar that is not on Mesita yet can be found, paid for on Stripe Checkout and added, with no account. The place is made with no owner and claimed later from Mesita Business. The server prices everything; the web never sends an amount. It has two faces: the `/add` page, the menus' Add (MESITA-6886; a Referrals card sits on top of it, MESITA-6888), which finds and pays on the page itself; and a modal of the guest frame, `components/guest/add/AddPlaceDialog.tsx`, opened from other pages. Both use the calls in `src/lib/api/add-place.ts`.

## The Add page, `/add`

`src/app/(guest)/add/page.tsx` draws `components/guest/create/CreatePage.tsx`. The tab reads "Add a place" and the canonical is `/add`. Since MESITA-6836 (Pato: "make a better design for this. responsive too") it is a photo page like Consumers, Businesses and Referrals: a street of small restaurants, cafés and bars at dusk (`public/guest/create.webp`, a generated picture) fills the window under a dark shade, with everything in white. On a phone the word Mesita sits on the photo and the bottom bar shows, Add lit (Add is its first tab, MESITA-6826):

- the title "Add a place." and three numbered steps, a white disc with a wine number before each (MESITA-6941, from the Design canvas's "Add · centered"): "Type the place's name.", "Our AI builds its full profile.", "Everyone on Mesita can find it." (`guest.create.steps.*`). The field focuses itself from `md` only, so a phone opens with its bottom bar (MESITA-6865); `add/loading.tsx` draws the same page, so the Add tab paints at once;
- one big field ("Restaurant, café or bar"; shorter since MESITA-6942 so it fits the pill at 375px, the field staying 16px), a plain text field with no browser clear ×, focused on load, with a wine **Add** button inside its right end: one white pill at every width (MESITA-6941; a phone stacked them before), the search glass from `md` only;
- the results, in a white card under the field: autocomplete as the visitor types (250 ms), then a second after the last key `consumer-places-suggest`'s deep mode (autocomplete plus text search, one list) replaces them when it finds as many or more (MESITA-6745);
- no "what the AI gathers" words since MESITA-6941 (Pato: "remove photos hours location reviews prices, contact and all that"); the six (Photos … Contact, MESITA-6864) left the catalogs;
- no steps row since MESITA-6898 (Pato: "make this page cleaner"); from `lg` three steps sat under the chips (The AI builds it, Everyone finds it, The owner claims it). Their words stay in the catalogs as `guest.create.uvps.*`.

From `md` all of it sits centred on the photo, the title and the steps centred over the bar, under an even dark shade (MESITA-6841, Pato: "keep the bar centered"), spaced 32px from the Referrals pill to the title, 28px to the steps and 36px to the field (MESITA-6943). On a phone too since MESITA-6941 (Pato: "vertically centered … it's better"): the Referrals pill stays at the photo's top, and the title, the steps and the field sit as one block in the middle, a pill's height above true centre, under a shade darkest behind the words.

From two letters, 250ms after the last key, the field asks `consumer-places-suggest` for Google places (places only, no addresses); only the newest answer lands. The rows list right under the field, in a white card, with no modal:

- a place Mesita has wears a green **On Mesita** and opens its page;
- a new place wears a black **Add** and opens the pre-checkout, `components/guest/create/CreateDialog.tsx` (MESITA-6759).

**The pre-checkout** shows the listing's photo (no credit line), name, kind and address (`previewToAdd`), then two cards side by side, stacked on a phone: **Add** (the place, US$20: an AI builds its profile, visible to all users on Mesita; plain lines since MESITA-6923) and **Add + Premier** (the place and a year of Premier, US$200: the add is included, and the card says "The place and one year of Premier", MESITA-6951), picked first. The options and prices are the pricing read's, from `consumer-place-create-anonymous-get`; with no options the cards are hidden. Under them, while the read says `partner_codes: true`, **Have a referral code?** in bold over an open field (`CodeField.tsx`; always open since MESITA-6923, Pato: "make referral code clearer, more obvious"; MESITA-6809 had hidden it behind a link), Apply inside its right edge; Enter applies too. The same function checks the code and answers each total with 20% off: the field becomes a green chip with the code, the percent and what the guest saves, and **Remove**, and both cards strike their list price. A refused code turns the field's border red and says why under it. A code typed but not applied is checked when Continue is pressed. `/add?code=<CODE>`, the **Add a place with this code** button on `/r/<CODE>`, opens with the code already applied; a code `/r/<CODE>` or `?code=` left in the browser in the last 30 days is applied the same way (`codeFromLink`, MESITA-6809). A link's code that the server refuses shows open, with its reason. The chosen card wears a 2px black border on grey, the other a hairline; each line is a black check (MESITA-6950). Last, a 52px black **Continue · US$total** over the Stripe line, which calls `consumer-place-create-anonymous-start` with `plan` 0 or 1 and the code, and opens Checkout in the same tab, returning to `/add`. No sign-in.

Enter picks the first row, or pays for the chosen one. "Searching…" shows while the first answer is out, and "No place by that name. Try another spelling or add the city." when none comes. The refusals below apply here too, a refusal's message showing in the card. Back from Stripe, the shell's dialog takes over at step 4.

## Where the modal opens

`openAddPlace()` (`add/open-add-place.ts`) fires a window event the one dialog in the shell listens to. It is opened from:

- `/business`: the hero's **Add your place** button;
- Discover on a phone: the carousel's Add card in an area with no places.

## The modal's steps

1. **Find.** "Add a place to Mesita", the line "Find it, pay once, and an AI builds its profile from the web.", and a field for the place's name. From two letters, 250ms after the last key, it asks `consumer-places-suggest` for Google places matching the words (cities left out); only the newest answer lands. A row Mesita already has is marked **On Mesita**.
2. **Already on Mesita.** Picking a marked row shows "{name} is on Mesita" with **Open its page** (the place) and Back.
3. **Pay.** Picking a new place reads the price from `consumer-place-create-anonymous-get`. The step reads "Add {name}", says the guest pays on Stripe's own page and gets the receipt by email, and offers **Continue · US$X**. Continue calls `consumer-place-create-anonymous-start` with the Google place id, the name and the page to return to; the answer's Checkout address opens in the same tab.
4. **Back from Stripe.** Stripe returns to the page Add a place was opened from with `?place_create=<row>`. The dialog removes the parameter, reads "Paid. Adding {name}" and "An AI is building its profile from the web. Its page opens here when it is ready.", and polls `consumer-place-create-anonymous-get` with `row_id` every 2.5 seconds. When the place is `created`, it opens `/place/<slug>`. A payment that ends `refunded`, `refund_pending`, `expired` or `disputed` reads "This place wasn't added" and "Your payment was refunded or never went through." A failed read simply waits for the next one.
5. **Cancelled.** Coming back with `cancel=1` tells the server to end the unpaid Checkout (`cancel: true`) and shows nothing.

Escape or Close leaves at any step.

The look is the frame's modal sheet ([The frame](frame.md#the-modals-look), MESITA-6950): a white sheet over a darker blurred window, a bottom sheet on a phone and 460px across from `md`. Each step opens with a tile: a grey sparkle to find and pay, a green check when the place is on Mesita or paid, a red alert when it was not added. The field is 52px with a grey 2px border that turns black on focus; a row is a pin tile, the name and address, and a green **On Mesita** or a black **Add** chip. Pay shows the price large in a grey box. The step forward is a 52px black button, back or close a grey one.

## Refusals and edge cases

- **Charging off.** When the server says adding is free (`paid: false`, or the start answers `free_mode`), the free add needs an account, so the dialog opens the `/app` page instead.
- **Already added meanwhile.** If the start answers that the place exists, the dialog opens it.
- **Refused.** Any other refusal shows the server's message, else "Couldn't add this place. Try again."
- **The modal sells the place only.** Premier and the referral code are on `/add`. How the price, the plans and the creation itself work is [Premier](../premier/README.md) and [Creation](../creation/README.md).

## Why these calls skip the gate

The anonymous gate answers a visitor's `consumer-places-suggest` with an empty list, which is what keeps Discover's search field off Google. Add a place needs the real answer, so its three calls go through `invokeAddEF` in `src/lib/api/_invoke.ts`, past the gate, with the publishable key and no session. The server limits anonymous callers per caller. These three, with the Upgrade page's two ([A place](place.md#the-upgrade-page)), are the `WEB_ANONYMOUS_ADD` list that the caller test allows by name ([What the guest web is](overview.md#the-calls)).
