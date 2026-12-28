# Ticket pages on the phone

The phone app (`apps/mobile`) is the only guest app with tickets. A voucher, a bid, a visit, a refund, a gift and a reservation open on one design: the same header, the same card, the same "What happened" list and at most two buttons. This page says where the tickets live, what each page shows and where its data comes from. How each ticket moves from step to step belongs to its type's folder, linked in each section.

## One design

`components/ticket-page.tsx` lays out every ticket, top to bottom:

1. **The header** (`TaskHeader`): Back, the ticket's type, the place (a tap opens it), and under them **the progress bar** (Pato, 2026-12-16, MESITA-7141, reversing MESITA-6805): one segment and one word a step, black where it has been, the status's colour where it stands, grey for what is to come. The steps, from `lib/ticket-progress.ts` and the catalog status: a reservation is Requested · Calling · Confirmed · Completed; a visit Scanned · Bill · Completed; a voucher Processing · Paid · Completed; a gift Sent · Received; a bid Sent · Accepted · Completed; a refund Pending · Processing · Sent · Completed; a referral Place paid · Cleared · Payout ([The Referral ticket](../referrals/me-referrals.md#the-referral-ticket)). A ticket that ended another way says its ending in the step it stopped at, with nothing after it.
2. **The card** (`ticket-card.tsx`): a band in the catalog's colour with the status word and its icon, the amount (a reservation's time) in large type and one or two lines that say what it means now; then, under the notches, a list of facts. A few facts answer a tap: a gift's link and a reservation's code copy themselves, a visit's paid part opens its receipt.
3. **What happened** (`happened.tsx`), straight on the white page: events oldest first, each with its time. A solid dot happened, a hollow one is still to come, a red one went wrong. An event the server sent no time for shows none.
4. **A quiet number** under the list, for a voucher's purchase and a visit: one tap copies it whole.
5. **One foot** (`task-foot.tsx`): the next thing to do in black, a second one outlined.

Every time on the phone goes through `lib/clock.ts`: "8:30 PM" in English, "8:30 pm" in Spanish; another day adds its date ("Dec 2, 3:40 PM"). Status words stay English in every language.

## Where the tickets live

- **Tickets** (`/tickets`, its own page over the tab bar, opened from Pay, Me or a push, `features/settings/screens/tickets-screen.tsx`) has the filters **Vouchers · Bids · Bills · Gifts · Refunds** (no All, no Reservations; Bills was Visits until MESITA-8095, and its key is still `visits`). Refunds is last and always shows; empty, it explains in a short text, with no steps, what happens when a place closes (MESITA-7387, [Refund](refund.md)). Bids shows only while the `bids` flag is on. Vouchers opens first, and a link can pick a filter with `?tab=`; a `?tab=bids` link while the flag is off opens Vouchers. Every filter lists the same row (`ticket-rows.ts`, drawn by `components/ticket-list.tsx`): straight on the white page with a hairline between two: the place's photo, its name over one fact, the signed amount over its status box. The filters wear Home's bar (`components/page-tabs.tsx`, MESITA-7212): rounded boxes, the icon beside its word, the open one ink; they fill the row, and scroll sideways when the words need more. What is still under way sits under **Now**: first what waits for the guest, marked **Answer**, then a visit in progress, live bids, then a payment the bank is confirming and gifts nobody took. Everything else sits under **Earlier**, newest first; a row from today says Today and its time.
- **Me › Reservations** (`/me/reservations`, `features/settings/screens/reservations-screen.tsx`) is its own page, apart from Tickets. It uses Tickets' rows, the day where the amount sits and the time beside the place: in four tabs (MESITA-7234): tables still under way under **Upcoming**, the soonest first, every table that ended under **Past**, the guest's own calendars under **Calendar**, and this month's count under **Limits** ([The monthly cap](../reservations/reservation-cap.md)). With no table ahead, Upcoming shows the calendar icon, one line and Find a place. Me's Reservations tile opens it, as do `/me/bookings`, `/reservations` and the old web links (`/reservations/upcoming`, `/reservations/past`, `/me/reservations/past`, `/saved/reservations`, `/saved?tab=reservations`). Each row opens `/reservations/<id>`.
- **Where the rows come from.** Bills' visits come from `consumer-visits-list`, newest first, with Load more. Vouchers, Refunds, Gifts and the payments shown on Bills come from the one wallet read, `consumer-wallet-get`. Bids come from `consumer-bids-list`. Reservations come from `consumer-reservations-list`, the newest 100 ahead and the newest 100 past; when either comes back full a line on Me › Reservations says so.
- **One meal, one ticket.** A payment that paid a visit is written on that visit. A payment that paid no visit is a row of its own and opens its receipt (`/tickets/receipt`).
- **One purchase, one ticket.** A voucher's row opens its ticket at every step, also while the card is still going through or after it failed.
- **Empty tabs** show their icon, one line and the one action that fills them.
- **When the field is missing.** The server sends `ticket_status` where it can. When an answer has none, the catalog's mappers read the stored column instead (`pay_bills.status`, `wallet_purchases.status`, `wallet_gifts.status`, `reservations.status`, `wallet_bids.status`).

## Visit (`/tickets/visit?id=`)

A visit is a bill at a place, read by `consumer-bill-get` with `{ tab_id }`. The bill's handshake step is `tab.state` (open, sent, accepted, confirming, declined, paid, cancelled, expired). That is a step, not a status: the catalog folds open, sent, accepted and declined into one **In progress**. The flow itself: [Pay bill](../pay-bill/README.md).

- **Live, no bill yet:** the visit page hands over at once to Pay Bill's QR screen (`/pay/code?billId=`), which follows the bill ([Buy and pay screens](../mobile-app/buy-and-pay-screens.md)).
- **Live, with a bill:** the ticket says the bill is open and counts down the time left to pay (`expires_at`); its facts are Bill, Tip, Your credits and You pay. **Open the bill** opens the same QR screen.
- **Confirming** (the waiter pressed Confirm): a spinner and "Confirming…", reading the bill every 2 seconds (`VISIT_READ_MS`) while the app is in front. After 20 seconds a line says the guest may leave.
- **Paid** (Completed): the card shows the total with its tip and how much came from credits; its facts are Bill, Tip, Discount and You paid when credit settled the bill for less, Your credits, and the card or the cash that paid the rest (a paid part opens its receipt). A paid card part adds **Paid to** and **Reference** ([The reference](rules.md)). Buttons: **Buy more credits** and **Get help**.
- **Ended** (Cancelled): the guest's sentence for why it ended, from `VISIT_CANCEL_GUEST`, in English or Spanish ([Visit cancel reasons](../pay-bill/visit-cancel-reasons.md)), and "Nothing was paid", or a softer line when cash may have been handed over. Its facts are the credits that came back and "Nothing recorded" for cash or card. **Show a new QR** opens Pay Bill again.

The row adds one quiet line the status does not say: "Waiting for the bill." on an open bill, "Not paid yet." on a sent or declined one, and "Waiting for the waiter's signature." on a paid bill the waiter has not signed. **What happened** (`visitEvents` in `features/settings/visit.ts`) lists the waiter's scan (the bill's `created_at`), the bill sent, each part that failed, paid, and Time ran out or Cancelled at the end.

No bill earns credit back: cashback is off, and the visit page draws no cashback panel. The server still sends `prepay_tip`, what a voucher would have saved (`_shared/bills/prepay-tip.ts`); the ticket does not draw it.

## Voucher (`/tickets/credit?placeId=&entry=`)

A voucher is credit bought ahead with `consumer-voucher-buy` ([Vouchers](../vouchers/README.md)). One purchase is one ticket (`features/settings/credit.ts`): `entry` names any line of it (the paid part, its bonus, its refund) or the purchase itself, and all of them open the same page. A link that names `<kind>.<ms>` still opens, the biggest amount winning a tie. A wallet line that no purchase made (old cashback, a grant) opens a plain page with its type and date; one that belongs to a gift forwards to the gift's ticket.

- **The amount** is what can be spent: the paid part while the bonus waits ("Ready to spend now. MX$200 more at 6:40 PM."), paid and bonus once it landed.
- **The facts:** You paid, Bonus with its percent and Your credits, then **Paid to** and **Reference** on a paid one. The card that paid is an event, "Paid with Visa •• 4242". A refunded one shows To your card, Credits removed and the card instead; a failed one says Your credits: None. A purchase still processing or failed names no card: the server has recorded none.
- **The bonus wait** is the voucher line's `bonus_after_sec`, shown on Admin › Pricing. The server writes `bonus_available_at` when the purchase settles (`availableAtFor` in `_shared/wallet/wallet.ts`). Whether a part is on hold comes from the wallet line's own `pending`, never the phone's clock.
- **The status** follows `voucherTicketStatus`: Processing, then Paid, bonus pending until the bonus lands, then Completed; Failed when the payment did not go through; Disputed while a chargeback is open, or lost and not yet taken back; Refunded once money went back.
- **Under the card:** the two legal lines from `checkout_copy` on a bought voucher, and the purchase number.
- **Buttons:** Done while the bank confirms; Try again after a failure; **Pay Bill** when there is credit to spend and **Gift credits** when the guest may send; Get help on a dispute; Buy again on a refund.

## Gift (`/tickets/gift?id=`)

A gift is credit sent to a friend ([Gifts](../gifts/README.md)). It is read from the wallet read's `gifts`; `giftView` in `features/settings/gift.ts` writes the page from where the guest stands, the sender or the friend.

- **Open, for the sender:** the page asks the server for the link (`consumer-gift-link-get`) as it opens and shows it as a fact; a tap copies it, and **Share link** opens the phone's share sheet. A gift too old to have a stored link shows no Link row. **Take back** asks first, then calls `consumer-gift-take-back`; a refusal names its reason (claimed, taken back or gone). The Gifts rows carry the same Take back.
- **Taken:** the sender sees who has it and **Send another gift**; the friend sees "+MX$300", who sent it, their credits at the place, and **Pay Bill** and **Reserve a table**.
- **Taken back:** the credits are the sender's again, the link reads "No longer works", and **Send a new gift**.

## Refund (`/tickets/refund?id=`)

What Mesita owes the guest for credit locked at a place whose Merchant account ended, with the bank account it is paid to: [The Refund ticket](refund.md).

## Reservation (`/reservations/<id>`)

The card's large value is the table's time, its line is the note, its facts are Day, People, the reference code and the guest's own note. What each moment shows and its buttons: [The guest's side](../reservations/guest-side.md#a-reservations-page). The flow: [Reservations](../reservations/README.md).

Two moves come only from the clock: a pending table whose time came reads Expired, unless an open counter-offer still waits until its deadline; a confirmed table reads Completed four hours after its time.

## Bid (`/tickets/bid`)

A bid is a guest's offer of cash for credit, sent to the places they picked. Its statuses: [The bid ticket](../bids/ticket.md); what the page shows and its buttons: [Bid Credits on the phone](../bids/mobile-app.md).
