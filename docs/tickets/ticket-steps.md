# Ticket pages on the phone

The phone app (`apps/mobile`) is the only guest app with tickets. A voucher, a bid, a visit, a gift and a reservation open on one design (MESITA-6794, 6795, 6803): the same header with the ticket's steps, the same card, the same "What happened" list and at most two buttons. This page says where the tickets live, what each page shows and where its data comes from. How each ticket moves from step to step belongs to its type's folder, linked in each section.

## One design

`components/ticket-page.tsx` lays out every ticket, top to bottom:

1. **The header** (`TaskHeader`): Back, the ticket's type, the place (a tap opens it), and its steps. The steps are the ones this ticket can still reach: a ticket that ended early (Failed, Cancelled, Expired, Taken back) shows the steps it took and then its status as the last one.
2. **The card** (`ticket-card.tsx`): a band in the catalog's colour with the status word and its icon, the amount (a reservation's time) in large type and one or two lines that say what it means now; then, under the notches, a list of facts. A few facts answer a tap: a gift's link and a reservation's code copy themselves, a visit's paid part opens its receipt.
3. **What happened** (`happened.tsx`): events oldest first, each with its time. A solid dot happened, a hollow one is still to come, a red one went wrong. An event the server sent no time for shows none.
4. **A quiet number** under the list, for a voucher's purchase and a visit: one tap copies it whole.
5. **One foot** (`task-foot.tsx`): the next thing to do in black, a second one outlined.

Every time on the phone goes through `lib/clock.ts`: "8:30 PM" in English, "8:30 pm" in Spanish, "20:30" in Portuguese; another day adds its date ("Dec 2, 3:40 PM"). Status words stay English in every language.

## Where the tickets live

- **Me › Tickets** (`/me/tickets`, `features/settings/screens/tickets-screen.tsx`) has six filters: **All · Vouchers · Bids · Visits · Gifts · Reservations**. Bids shows only while the `bids` flag is on. All opens first, and a link can pick a filter with `?tab=`. Every filter lists the same row (`ticket-rows.ts`): the place's photo, what it is, the place and one fact, the signed amount (a reservation's day; its time sits beside the place) over its status box. What is still under way sits under **Now**: first what waits for the guest, marked **Answer**, then a visit in progress, live bids, tables (the soonest first), then a payment the bank is confirming and gifts nobody took. Everything else sits under **Earlier**, newest first; a row from today says Today and its time.
- **Reservations** is a filter of Tickets, not a page. Me's Reservations tile opens it (`/me/tickets?tab=reservations`), as do the old addresses `/me/bookings`, `/me/reservations` and `/reservations`. Each one opens at `/reservations/<id>`.
- **Where the rows come from.** Visits come from `consumer-visits-list`, newest first, with Load more; until every page is read, All hides anything older than the oldest visit it holds, so a new page never lands between rows. Vouchers, Gifts and the payments shown on Visits come from the one wallet read, `consumer-wallet-get`. Bids come from `consumer-bids-list`. Reservations come from `consumer-reservations-list`, the newest 100 ahead and the newest 100 past; when either comes back full a line says so. Load more on visits never hides a reservation.
- **One meal, one ticket.** A payment that paid a visit is written on that visit. A payment that paid no visit is a row of its own and opens its receipt (`/pay/receipt`).
- **One purchase, one ticket.** A voucher's row opens its ticket at every step, also while the card is still going through or after it failed.
- **Empty tabs** show their icon, one line and the one action that fills them.
- **When the field is missing.** The server sends `ticket_status` where it can. When an answer has none, the catalog's mappers read the stored column instead (`pay_bills.status`, `wallet_purchases.status`, `wallet_gifts.status`, `reservations.status`, `wallet_bids.status`).

## Visit (`/me/visit?id=`)

A visit is a bill at a place, read by `consumer-bill-get` with `{ tab_id }`. The bill's handshake step is `tab.state` (open, sent, accepted, confirming, declined, paid, cancelled, expired). That is a step, not a status: the catalog folds open, sent, accepted and declined into one **In progress**. The flow itself: [Pay bill](../pay-bill/README.md).

- **Live, no bill yet:** the visit page hands over at once to Pay Bill's QR screen (`/pay/code?billId=`), which follows the bill ([Buy and pay screens](../mobile-app/buy-and-pay-screens.md)).
- **Live, with a bill:** the ticket says the bill is open and counts down the time left to pay (`expires_at`); its facts are Bill, Tip, Your credits and You pay. **Open the bill** opens the same QR screen.
- **Confirming** (the waiter pressed Confirm): a spinner and "Confirming…", reading the bill every 2 seconds (`VISIT_READ_MS`) while the app is in front. After 20 seconds a line says the guest may leave.
- **Paid** (Completed): steps QR · Bill · Payment · Receipt. The card shows the total with its tip and how much came from credits; its facts are Bill, Tip, Discount and You paid when credit settled the bill for less, Your credits, and the card or the cash that paid the rest (a paid part opens its receipt). Buttons: **Buy more credits** and **Get help**.
- **Ended** (Cancelled): the guest's sentence for why it ended, from `VISIT_CANCEL_GUEST`, in English, Spanish or Portuguese ([Visit cancel reasons](../pay-bill/visit-cancel-reasons.md)), and "Nothing was paid", or a softer line when cash may have been handed over. Its facts are the credits that came back and "Nothing recorded" for cash or card. **Show a new QR** opens Pay Bill again.

The row adds one quiet line the status does not say: "Waiting for the bill." on an open bill, "Not paid yet." on a sent or declined one, and "Waiting for the waiter's signature." on a paid bill the waiter has not signed. **What happened** (`visitEvents` in `features/settings/visit.ts`) lists the waiter's scan (the bill's `created_at`), the bill sent, each part that failed, paid, and Time ran out or Cancelled at the end.

No bill earns credit back: cashback left the product on 2026-12-04, and the visit page draws no cashback panel. The server still sends `prepay_tip`, what a voucher would have saved (`_shared/bills/prepay-tip.ts`); the ticket does not draw it.

## Voucher (`/me/credit?placeId=&entry=`)

A voucher is credit bought ahead with `consumer-voucher-buy` ([Vouchers](../vouchers/README.md)). One purchase is one ticket (`features/settings/credit.ts`): `entry` names any line of it (the paid part, its bonus, its refund) or the purchase itself, and all of them open the same page. A link that names `<kind>.<ms>` still opens, the biggest amount winning a tie. A wallet line that no purchase made (old cashback, a grant) opens a plain page with its type and date; one that belongs to a gift forwards to the gift's ticket.

- **Steps:** Card · Paid · Bonus ready, the last only when there is a bonus. Failed takes the place of Paid; Disputed and Refunded come last.
- **The amount** is what can be spent: the paid part while the bonus waits ("Ready to spend now. MX$400 more at 6:40 PM."), paid and bonus once it landed.
- **The facts:** You paid, Bonus with its percent and Your credits. The card that paid is an event, "Paid with Visa •• 4242". A refunded one shows To your card, Credits removed and the card instead; a failed one says Your credits: None. A purchase still processing or failed names no card: the server has recorded none.
- **The bonus wait** is the voucher line's `bonus_after_sec`, shown on Admin › Offers. The server writes `bonus_available_at` when the purchase settles (`availableAtFor` in `_shared/wallet/wallet.ts`). Whether a part is on hold comes from the wallet line's own `pending`, never the phone's clock.
- **The status** follows `voucherTicketStatus`: Processing, then Paid, bonus pending until the bonus lands, then Completed; Failed when the payment did not go through; Disputed while a chargeback is open, or lost and not yet taken back; Refunded once money went back.
- **Under the card:** the two legal lines from `checkout_copy` on a bought voucher, and the purchase number.
- **Buttons:** Done while the bank confirms; Try again after a failure; **Pay Bill** when there is credit to spend and **Gift credits** when the guest may send; Get help on a dispute; Buy again on a refund.

## Gift (`/me/gift?id=`)

A gift is credit sent to a friend ([Gifts](../gifts/README.md)). It is read from the wallet read's `gifts`; `giftView` in `features/settings/gift.ts` writes the page from where the guest stands, the sender or the friend.

- **Steps:** Sent · Received, or Sent · Taken back.
- **Open, for the sender:** the page asks the server for the link (`consumer-gift-link-get`) as it opens and shows it as a fact; a tap copies it, and **Share link** opens the phone's share sheet. A gift too old to have a stored link shows no Link row. **Take back** asks first, then calls `consumer-gift-take-back`; a refusal names its reason (claimed, taken back or gone). The Gifts rows carry the same Take back.
- **Taken:** the sender sees who has it and **Send another gift**; the friend sees "+MX$300", who sent it, their credits at the place, and **Pay Bill** and **Reserve a table**.
- **Taken back:** the credits are the sender's again, the link reads "No longer works", and **Send a new gift**.

## Reservation (`/reservations/<id>`)

Steps: **Pending · Calling · Confirmed · Completed** (`stepsFor` in `features/reservations/status.ts`). One that ended as Declined, Cancelled or Expired shows the steps it reached and that word last. The card's large value is the table's time, its line is the note, its facts are Day, People, the reference code and the guest's own note. What each moment shows and its buttons: [The guest's side](../reservations/guest-side.md#a-reservations-page). The flow: [Reservations](../reservations/README.md).

Two moves come only from the clock: a pending table whose time came reads Expired, unless an open counter-offer still waits until its deadline; a confirmed table reads Completed four hours after its time.

## Bid (`/me/bid`)

A bid is a guest's offer of cash for credit, sent to the places they picked. Its steps are Live · Accepted · Bonus ready; one that ended shows Live and its status, and a won one that was refunded or disputed ends at that. Its statuses: [The bid ticket](../bids/ticket.md); what the page shows and its buttons: [Bid Credits on the phone](../bids/mobile-app.md).
