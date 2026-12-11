# 17. Buy Credits and Pay Bill on the phone

How the phone app's screens buy credits, pay a bill and send a gift. The look of the Pay tab is [14. The Pay tab](mobile-app-pay-tab.md); the money rules (vouchers, the credit line, the handshake, refunds) are Docs › Credits.

## A place's offers: Buy Credits

`place/[id]/offers` (`features/place/screens/offers-screen.tsx`) lists Small · Medium · Big as one column of low white rows, always all of them.

- **The place's credit.** Directly above the rows one thin grey line reads "MX\$4,000 of MX\$6,000 credits available": the offer read's `place_credit`, `available_cents` of `limit_cents`, in the place's currency, worded by the shared `placeCreditWords`. A sold-out place with a limit reads "MX\$0 of MX\$6,000 credits available"; an answer with no amounts or a place with no limit shows no line. The available amount counts purchases still being paid.
- **A row** holds the size and its bonus percent, what the guest pays and gets, the split between now and the bonus that lands later, and the pick mark ([the place screen table](mobile-app.md)).
- **One pick, one button.** A tap picks the row; a tap on another replaces the pick. One button at the bottom reads the picked row's title and is the only way to buy; with no row picked it reads "Select an offer", disabled. Rows are locked while a charge is out.
- **A voucher that cannot be bought** keeps its row, grey, with one label that says why (one table, `offerLockWord` in the shared `lib/offers.ts`; English in every language) and cannot be picked: **Sold out** when its face value is over the place's available credit · **Not available** when the owner switched it off, or Mesita's override `admin_vouchers_off` is on · **Paused for now** under Mesita's buying pause or while Stripe is not charging, a place with no Stripe account included (`vouchers_paused: stripe`) · **Not at this place yet** when the place cannot sell at all. A link that asks for a voucher opens the list with that row picked only when it can be bought. Every amount reads through `moneyLabel`.
- **Two legal lines** under the footer print the stored no-refund statement and invoice line from the offer read's `checkout_copy` (edited in Admin › Offers › Checkout copy); an answer without a line falls back to the default wording.

## The checkout

The button opens `/wallet/place/<id>/buy`, the native checkout for one voucher: what you pay and get, Pay with the saved card in use (Change opens Payment methods; no card, Add a card), Pay {price}. It sends `consumer-voucher-buy` with `card_pm_id` and the line's `expected_cents`, so a changed price answers 409 `price_changed` and the pick stays; it runs the bank's check when asked, reads the purchase until paid (up to a minute), then opens the Loyalty Card. One request id per voucher, card and price, kept across an unknown outcome. Signed out, Buy Credits asks for sign-in first. Apple Pay and Google Pay on this screen are [7.1 Data: money](mobile-app-data-money.md).

## The Loyalty Card and Send Gift

`/wallet/place/<id>` is the Loyalty Card (the dark box with the card, View Place · Buy Credits · Pay Bill · Send Gift, the held line, Pending Bonuses, the place's history, Remove from Wallet for a pinned empty card). `/wallet/place/<id>/send` is Send Gift (open gifts first, the twelve-key pad, Pack, then WhatsApp · Instagram · Messages · Copy link, Take it back). `/wallet/send` picks the card. Pay's gift box, the place's Credits button, Notifications, Tickets › Gifts and a gift's or a credit's ticket all open these. Members only.

## The place lists: Buy Credits and Pay Bill

Pay's green **Buy Credits** tile and black **Pay Bill** tile each open one list of places (`features/pay/screens/places-screen.tsx`): the search, then a white card per place on a grey ground with the photo, the name and the guest's credits there, \$0 included. On Buy Credits a card shows the place's rates and one Buy Credits button, which opens the place's offers. On Pay Bill a card shows a big black Pay with white words, which opens the QR for that place (`/pay/code`), with Buy Credits at its left where the place sells. A place whose bill cannot be paid here stays listed with "No checkout here" and no Pay: the server's `checkout_ok` decides (`outside_ok` from an older server; missing both counts as payable). The yellow line on both reads "Tip: Buy credits before paying bill to get bonus."

## Pay Bill

Pay Bill is waiter-led: the guest shows the QR, the waiter scans it on [Mesita Service](mesita-service.md). Visits are paid tickets only: a live bill shows on the QR screen alone and an unpaid one is never a visit. When one side of the handshake goes silent past its grace without giving its half, the ticket ends as a cancel, both screens say who left, and the guest gets a `ticket_ended` notification ("Nothing was charged"); it never counts toward a suspension. The grace numbers are Admin's; the rules are Docs › Credits.

## Adding a place

Every Add opens the app's own Add screen (`place/add`, `features/place/screens/add-screen.tsx`). While Admin › Configurations › Creation › Charge to add a place is on, every row reads "Add · {price}" and its tap opens the paid confirm (`components/paid-add-card.tsx`): the price or the products to pick from, then "Pay {price} · Add to Mesita", which opens Stripe Checkout in the in-app browser. A 402 from the free create turns the screen paid with the 402's price; a 402 never creates a place. Checkout comes back to `/place/add-done?place_create=<row>`; a guest who closes the sheet is sent there with `cancel`, which ends an unfinished session or keeps a completed one. An existing place opens instead. The backend is Docs › Create · Enrich · Edit § E; what the stores say about this purchase is [12. What the stores let the phone app sell](mobile-app-store-rules.md).
