# The money screens

How the phone shows money: the Pay tab's place lists, a place's offers and the native checkout, a place's Credits and Send Gift, Pay Bill's QR, Bid Credits, a gift link, and paying to add a place. The money systems themselves live elsewhere: [Vouchers](../vouchers/README.md) (Buy Credits), [Pay bill](../pay-bill/README.md), [Bids](../bids/README.md), [Gifts](../gifts/README.md), [Credits](../credits/README.md) and [Tickets](../tickets/README.md). The data rules (request ids, the one wallet read, the default card, Apple Pay) are [Data: money](data-money.md). Every money screen is members only.

## The Pay tab

The Pay tab (`features/pay/screens/pay-screen.tsx`) holds the live bid while there is one, the black **Pay Bill** tile, green **Buy Credits** beside blue **Bid Credits** (with the `bids` flag), the Method and Tickets half tiles, and My Credits (one row per place, with its Send Gift button). Its look is [Pay bill › the phone's Pay tab](../pay-bill/mobile-pay-tab.md). Signed out, Pay shows a sign-in line.

## The place lists

Buy Credits and Pay Bill each open one list of places (`features/pay/screens/places-screen.tsx`): the search, then a white card per place with the photo, the name and the guest's credits there, $0 included. The search also lists Google-only places under the Mesita ones, marked "Not on Mesita", with no button.

- **On Buy Credits** a card has one green button per voucher, **Small** and **Big**, each with its bonus percent and its price; it opens the place's offers with that voucher picked. A voucher the place does not sell is grey, "Not sold here". The prices are `offers.voucher_cents` from `consumer-pay-places-list`, the stored price in the place's currency; a button with no price in the answer shows none.
- **On Pay Bill** a card has one wide black Pay Bill, which opens the QR for that place (`/pay/code`). A place whose bill cannot be paid here stays listed with "No checkout here" and no button: the server's `checkout_ok` decides (`outside_ok` from an older server; missing both counts as payable). This list carries the green line "Tip: Buy credits before paying bill to get bonus.", which switches to Buy Credits.

## A place's offers

`place/[id]/offers` (`features/place/screens/offers-screen.tsx`) lists the two vouchers, **Small · Big**, as one column of low white rows, always both (`ALWAYS_SHOWN` in the shared `lib/offers.ts`).

- **The place's credit.** Above the rows, one grey line reads "MX$4,000 of MX$6,000 credits available": the offer read's `place_credit`, `available_cents` of `limit_cents`, worded by the shared `placeCreditWords`. An answer with no amounts, or a place with no limit, shows no line. Available counts purchases still being paid.
- **A row** holds the size and its bonus percent, what the guest pays and gets, the split between now and the bonus that lands later, and the pick mark ([The place screen](place-screen.md)).
- **One pick, one button.** A tap picks a row; another tap replaces the pick. One button at the bottom reads the picked offer and is the only way to buy; with nothing picked it reads "Select an offer", disabled. Rows lock while a charge is out.
- **A voucher that cannot be bought** keeps its row, grey, with one word that says why (`offerLockWord` in the shared `lib/offers.ts`, English in every language): **Sold out** when its face value is over the place's available credit · **Not available** when the owner switched it off or Mesita's override is on · **Paused for now** under Mesita's buying pause or while Stripe is not charging, including a place with no Stripe account · **Not at this place yet** when the place cannot sell at all. A link that asks for a voucher opens with that row picked only when it can be bought.
- **Two legal lines** under the button print the stored no-refund statement and invoice line from the offer read's `checkout_copy` (edited in Admin); an answer without them falls back to default wording.

## The checkout

The button opens `/wallet/place/<id>/buy` (`features/pay/screens/buy-screen.tsx`), the native checkout for one voucher: what you pay and get, the saved card in use (Change opens Payment methods; no card, Add a card), and Pay {price}. Apple Pay or Google Pay sits above the card where on. It sends `consumer-voucher-buy` with `card_pm_id` and the line's `expected_cents`, so a changed price answers 409 `price_changed` and the pick stays. It runs the bank's check when asked, reads the purchase until paid (up to a minute), then opens the place's Credits. One request id per voucher, card and price, kept across an unknown outcome.

## A place's Credits and Send Gift

- `/wallet/place/<id>` is the guest's **credits at one place** (`features/wallet/screens/loyalty-card-screen.tsx`): a black box with the pink card (the amount, the next bonus and its clock) and up to five round buttons, Buy Credits · Bid Credits · Pay Bill · Send Gift · View Place, each only where it works; the held line; then this place's **Tickets**, Vouchers · Bids · Visits · Gifts, and Remove from Wallet for a pinned empty card. The bids come from the route, because the wallet feature cannot read `features/pay`.
- `/wallet/place/<id>/send` is **Send Gift**: open gifts first, the twelve-key pad, Pack, then WhatsApp · Instagram · Messages · Copy link, and Take it back. A sent gift ends on its ticket with the share sheet open.
- `/wallet/send` picks the card to send from.

Pay's gift box, the place's Credits row, Notifications, Tickets › Gifts and a gift's or credit's ticket all open these.

## A gift link

`/pay/gift/<token>` (`gift-claim-screen.tsx`) previews the gift and offers Take the credit, which stays offered under any failure but the four final refusals (`gone`, `claimed`, `taken_back`, `own_gift`). A claimed or expired gift is "no longer available".

## Pay Bill

Pay Bill is waiter-led: the guest opens the QR for a place, the waiter scans it on Mesita Service and sends the bill. It is one screen from QR to paid, `/pay/code` (`features/pay/screens/code-screen.tsx`, its boxes in `bill-pieces.tsx`), under the one header of [Design system](design-system.md): Cancel, "Pay Bill" over the place, the clock, and four short segments for QR, Bill, Payment and Receipt.

| Step | What the guest sees | The buttons |
| --- | --- | --- |
| QR | "Show this to your waiter" on black, the credits they have here, the QR on white; with no place picked, their credits by place under it | none |
| Bill | The waiter's digits as they are typed | Show my QR |
| Bill, sent back | "You said the amount is wrong", waiting for the fix | none |
| Payment | Bill, Tip, Your credits and **You pay** on black; how to pay it ([Paying by card](../pay-bill/paying-by-card.md)); the green Prepay line; Wrong amount and Not my bill as links | Pay MX$X · I'll pay MX$X at the table · Pay with my credits |
| Waiting | What the waiter takes, then who said yes and who has not | Show my QR |
| Confirming | The amount and a spinner | Continue the bank check and Pay another way, when one was left open |
| Receipt | "Paid" on green, how it was paid, the lines, Credits left here from a fresh read | Done · See ticket |
| Ended | "Checkout ended" on red, why, what happened to the money | Show a new QR · Back to Pay |

- **The way out follows the bill.** A live bill's Cancel asks, then ends it for both sides; with no live bill Cancel only closes the page. While a payment is on its way the word is Close, and nothing is cancelled. Paid and Ended have none: their buttons leave. Swipe and Android Back never end a bill.
- **One notice at a time**, over the boxes (`billNotice` in `bill-notice.ts`): a payment being checked, no connection, the waiter away and its countdown, checked by Mesita, what just failed, the amount changed, the clock running out, then plain information. A refused card speaks on its own row.
- **Paid is final.** It stays until the guest taps; the reads and the new QRs stop and the phone may dim. The wallet, the tickets and the places are read again at once. A link to a bill already paid opens its ticket.
- A bill in Stripe's test mode says so at the foot of the page.

When one side goes silent past its grace, the ticket ends as a cancel, both screens say who left, and the guest gets a `ticket_ended` notice ("Nothing was charged"). Only paid tickets are visits. The QR's states without signal are [Screen states](screen-states.md); the handshake, the grace times and the rules are [Pay bill](../pay-bill/README.md).

## Bid Credits

With the `bids` flag on, Pay's blue tile opens `/pay/bid` (`bid-screen.tsx`): send a bid to a place, then watch the live bid; a bid's ticket is `/me/bid`. The place screen's Bid Credits shows only where the place takes bids. How the phone draws Bids is [Bids › on the phone](../bids/mobile-app.md).

## Adding a place

Every Add opens the app's own Add screen (`place/add`, `features/place/screens/add-screen.tsx`), which is also the signed-out bar's Create tab (`(tabs)/create`, MESITA-6826). It wears the guest web's Create page (MESITA-6827, [Add a place](../guest-web/add-a-place.md)): a faint pink page, the **Built by AI** chip, **Create a place** and its line, one big pill field with an ink **Create** (it creates the first place found), then the six pills of what the AI gathers, which the places found replace once two letters are typed, each row with an ink **Create** (or "Add · {price}"), and the three reason cards. The Create tab draws no navigation header and does not open the keyboard (it would hide the bar); Search's Add opens typing, its header only a Back. While Admin's "Charge to add a place" is on, every row reads "Add · {price}" and opens the paid confirm (`components/paid-add-card.tsx`): the price or the products to pick from, then "Pay {price} · Add to Mesita", which opens Stripe Checkout in the in-app browser. A 402 from the free create turns the screen paid with the 402's price; a 402 never creates a place. Checkout returns to `/place/add-done?place_create=<row>`; a guest who closes the sheet is sent there with `cancel`, which ends an unfinished session or keeps a completed one. A place Mesita already has opens instead. How a place is created is [Creation](../creation/README.md). **No account is needed** (MESITA-6761): a visitor searches, pays and returns through the guest web's anonymous doors (`callEdge`'s `noAccount`), the return carries `visitor=1`, and the place is made with no owner. Only a free add (charging off) asks to sign in. What the stores say about this purchase is [What the stores let the phone app sell](store-rules.md).
