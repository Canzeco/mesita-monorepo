# The money screens

How the phone shows money: the Pay tab's place lists, a place's offers and the native checkout, a place's card and Send Gift, Pay Bill's QR, Bid Credits, a gift link, and paying to add a place. The money systems live elsewhere: [Vouchers](../vouchers/README.md) (Buy Credits), [Pay bill](../pay-bill/README.md), [Bids](../bids/README.md), [Gifts](../gifts/README.md), [Credits](../credits/README.md) and [Tickets](../tickets/README.md). The data rules are [Data: money](data-money.md). Every money screen is members only.

## The Pay tab

The Pay tab (`features/pay/screens/pay-screen.tsx`) has the black header with a Method chip, two tiles, green **Buy Credits** and pink **Pay Bill** (Pay Bill buttons elsewhere stay `payBill` black), the live bid while there is one, and a black box with the guest's cards, which scroll inside it (MESITA-8099). Its look: [the phone's Pay tab](../pay-bill/mobile-pay-tab.md).

## The place lists

Buy Credits, Pay Bill (`/pay/places?door=prepay` or `pay`, `places-screen.tsx`) and Gift Credits (`/wallet/send`, `gift-places-screen.tsx`) each list every place in one card (`place-box.tsx`, MESITA-7257): a round photo, name, where it is, the guest's credits, then the button. Buy Credits and Pay Bill wear Mini's black header with Back and the Method chip and look like Mini's lists, plus a search; **the guest's own places come first, the nearest on top**, then every other place in its order ([Lanes and feeds](../discovery/lanes-and-feeds.md)). The three draw one button (`place-button.tsx`, MESITA-7473), in the door's color; where a place cannot do it, it is grey and blocked, with a lock and **Not available**. The search also lists Google-only places under the Mesita ones, marked "Not on Mesita", without a button. On Pay Bill a green strip between the header and the search ("Tip: Buy credits first and get a bonus.") opens the Buy Credits list (MESITA-7233); Buy Credits shows it too, without arrow or tap.

- **On Buy Credits** a card has one green button per voucher, **Small** and **Big**, each with its bonus percent and its price; it opens the place's offers with that voucher picked. A voucher the place does not sell is blocked. The prices are `offers.voucher_cents` from `consumer-pay-places-list`, in the place's currency.
- **On Pay Bill** a card has one wide black Pay Bill, which opens the QR for that place (`/pay/code`). Places that can take a bill come first ([Where checkout is on](../pay-bill/pay-is-waiter-led.md#where-checkout-is-on)); the rest show it blocked.
- **On Gift Credits** the places where the guest holds credits come first, with **Gift Credits**; the rest, and credit still pending, show it blocked. The green strip ("Tip: Buy credits first, then gift them.") opens the Buy Credits list. With `sending_live` off the page says only "Gift Credits is coming soon".

## A place's offers

`place/[id]/offers` (`features/place/screens/offers-screen.tsx`) lists **Small · Big** as one column of green cards, always both (`ALWAYS_SHOWN` in `lib/offers.ts`), plus gold [Special](../vouchers/special-for-guests.md) cards.

- **The place's credit.** Above the rows, one small grey line reads "Taquería Orinoco has MX$4,000 left to sell": the offer read's `place_credit.available_cents`, worded by the shared `placeCreditWords`. An answer with no amounts, or a place with no limit, shows no line. Available counts purchases still being paid.
- **A row** holds the size and its bonus percent, what the guest pays and gets, the split between now and the bonus that lands later, and the pick mark ([The place screen](place-screen.md)).
- **One pick, one button.** A tap picks a row; another tap replaces the pick. One button at the bottom reads the picked offer and is the only way to buy; with nothing picked it reads "Select an offer", disabled. Rows lock while a charge is out.
- **How many.** A minus and plus over the button take 1 to 5 of the pick (`payPick` in `features/place/pay-pick.ts`), capped by the offer's `stock.max_qty`; the button and the checkout show the totals.
- **A voucher that cannot be bought** keeps its row, grey, with one word that says why (`offerLockWord` in the shared `lib/offers.ts`, English in every language): **Sold out** when its face value is over the place's available credit · **Not available** when the owner switched it off or Mesita's override is on · **Paused for now** under Mesita's buying pause or while Stripe is not charging, including a place with no Stripe account · **Not at this place yet** when the place cannot sell at all. A link that asks for a voucher opens with that row picked only when it can be bought.
- **Two legal lines** under the button print the stored no-refund statement and invoice line from the offer read's `checkout_copy`; an answer without them falls back to default wording.

## The checkout

The button opens `/wallet/place/<id>/buy` (`features/pay/screens/buy-screen.tsx`), the native checkout for 1 to 5 of one voucher: what you pay and get in all, the saved card in use (Change opens Payment methods; no card, Add a card), and Pay {price}. Apple Pay or Google Pay sits above the card where on. It sends `consumer-voucher-buy` with `card_pm_id`, the quantity and one unit's `expected_cents`, so a changed price answers 409 `price_changed` and the pick stays. It runs the bank's check when asked, reads the purchase until paid (up to a minute), then opens the place's card. Several that no longer fit (`place_cap`) ask for fewer; past the guest's own limit (`guest_cap`), to spend first. One request id per guest, voucher, quantity, card, price, kept across an unknown outcome.

## A place's card and Send Gift

- `/wallet/place/<id>` is the guest's **card at one place**, one screen for Mesita and Mesita Mini (`features/wallet/screens/place-card-screen.tsx`, MESITA-8095, MESITA-8099), described in [Mesita Mini](mesita-mini.md): the card with its pending bonuses, the squares Buy Credits · Pay Bill · Gift Credits, and the place's tickets, Vouchers · Bills · Gifts · Refunds. In Mesita its band has a **Card** pill, always on, and the arrow beside the place's name opens the place's page. A card has no Remove, no stamps and no Bids tab: a place's bids are in Me › Tickets. A card whose place left Mesita, or whose credit is all locked, offers none of the three. Credit locked because the place's Merchant account ended shows with a lock and a line saying Mesita pays when the restaurant pays; See your Refund opens [its ticket](../tickets/refund.md) ([Terminate a Merchant account](../credit-lines/terminate-a-commerce-account.md)).
- `/wallet/place/<id>/send` is **Send Gift**: open gifts first, the twelve-key pad, Pack, then WhatsApp · Instagram · Messages · Copy link, and Take it back. A sent gift ends on its ticket with the share sheet open.

## A gift link

`/pay/gift/<token>` (`gift-claim-screen.tsx`) previews the gift and offers Take the credit, which stays offered under any failure but the four final refusals (`gone`, `claimed`, `taken_back`, `own_gift`). A claimed or expired gift is "no longer available".

## Pay Bill

The guest shows a place's QR, the waiter scans it on Mesita Service and sends the bill, and the guest picks how to pay. It is one white screen from QR to paid, `/pay/code` (`features/pay/screens/code-screen.tsx`, its pieces in `bill-pieces.tsx`), under the one header of [Design system](design-system.md): Cancel, "Pay Bill" over the place, the clock, and five wordless segments for QR, Amount, Method, Cash pay and Receipt. A card or credits go from the third to the fifth. The clock is off on the QR and the receipt.

| Step | What the guest sees | The buttons |
| --- | --- | --- |
| QR | "Show this to your waiter" and the QR on black | none |
| Amount | "Your waiter is typing" over the total, the bill and the tip under it, live | Show my QR |
| Amount, sent back | "You said the amount is wrong", "Your waiter is fixing it." | none |
| Method | Bill, Tip, **Use my credits** with its switch, and **You pay** on black; the saved card with Change, and "Cash or card terminal" ([Paying by card](../pay-bill/paying-by-card.md)); the green Prepay line; Wrong amount and Not my bill as links | Pay MX$X with card · Continue · Pay with my credits |
| Method, card refused | The card with a red border, "Declined, not charged" and Change; nothing is picked | Choose how to pay (off) |
| Cash pay | "Pay your waiter" and the amount. After the waiter's Not yet: "Your waiter hasn't received it" | I paid · Change method |
| Cash pay, waiting | "You paid" and the amount, "Waiting for your waiter" | none |
| Confirming | The amount and a spinner, "Don't pay again yet." | Continue the bank check and Pay another way, when one was left open |
| Receipt | The green Paid pill, the total and its date, the lines, and what paid it | Done · Share receipt |
| Ended | "Checkout ended" on red, why, what happened to the money; no segments | Show a new QR · Back to Pay |

- **Cash pay sends nothing by itself.** Continue only opens it; I paid sends the guest's accept. The phone remembers a switched-off Use my credits for the bill, so leaving and coming back shows the same amount.
- **The way out follows the bill.** Cancel stands on QR, Amount, Method and a wrong amount; on a live bill it asks, then ends it for both sides. Cash pay, the wait for the waiter, Receipt and Ended have none: their buttons lead on. A payment on its way shows Close only once it takes too long, and nothing is cancelled. Swipe and Android Back never end a bill.
- **One notice at a time**, over the boxes (`billNotice` in `bill-notice.ts`): no connection, the waiter away and its countdown, what just failed, the clock running out, then plain information (a new ticket, a changed amount). A refused card speaks on its own row.
- **Paid is final.** It stays until the guest taps; the reads and the new QRs stop and the phone may dim. The wallet, the tickets and the places are read again at once. A link to a bill already paid opens its ticket.
- A bill in Stripe's test mode says so at the foot of the page.

When a watched side goes silent past its grace ([Live screens](../pay-bill/live-screens.md)), the ticket ends as a cancel, both screens say who left, and the guest gets a `ticket_ended` notice ("Nothing was charged"). Only paid tickets are visits. The QR's states without signal are [Screen states](screen-states.md); the handshake, the grace times and the rules are [Pay bill](../pay-bill/README.md).

## Bid Credits

Bid has no button beside Buy Credits (Pato, MESITA-7775): it is the third choice on a place's [Offers page](../offers/the-offers-page.md), where the place takes a bid now. It opens `/pay/bid?placeId=<id>` (`bid-screen.tsx`), that place picked; its ticket is `/tickets/bid`. The phone's Bids: [Bids › on the phone](../bids/mobile-app.md).

## Adding a place

Three pages, each sliding over the last (MESITA-7138):

1. **Find it** (`/place/add`, `add-screen.tsx`): white, the search field first and fixed, so the keyboard never covers it; under it the three reasons, which the places found replace from two letters on. What was typed in Search is looked up at once. Nothing is created here.
2. **See it** (`/place/add-place?gid=`, `add-preview-screen.tsx`): Google's photo with its author, name, kind, review count (never stars) and address (`consumer-places-suggest` `previewPlaceId`, read once per place), then what adding it gives and its price, US$20. Premier is not sold here; it has its own page (MESITA-7219). A place this guest may not add says why and has no button. Home, Search, Saved and `/place/google/<gid>` links open this page directly. While adding is free its button adds the place.
3. **Pay** (`/place/add-pay`, `add-pay-screen.tsx`): the place, the referral code, the total, then Stripe Checkout in the in-app browser.

A 402 from the free create goes on to the pay page with the 402's price; it never creates a place. Checkout returns to `/place/add-done?place_create=<row>`; a guest who closes the sheet is sent there with `cancel`, which ends an unfinished session or keeps a completed one. A place Mesita already has opens instead ([Creation](../creation/README.md)). The app calls only the member doors (`consumer-place-create-get`, `consumer-place-create-start`, MESITA-6842); buying with no account is the guest web's. What the stores say: [store rules](store-rules.md).
