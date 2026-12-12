# Ticket pages on the phone

The phone app (`apps/mobile`) is the only guest app with tickets. Every ticket wears its one catalog status, but each type shows its progress its own way: a visit hands over to Pay Bill and then shows a receipt, a voucher shows two credit parts, a gift shows three tabs, a reservation shows a stepper, a bid shows its own ticket. This page says where the tickets live, what each page shows and where its data comes from. How each ticket moves from step to step belongs to its type's folder, linked in each section.

## Where the tickets live

- **Me › Tickets** (`/me/tickets`, `features/settings/screens/tickets-screen.tsx`) has five filters: **All · Vouchers · Bids · Visits · Gifts**. Bids shows only while the `bids` flag is on. All opens first, and a link can pick a filter with `?tab=`. Every filter lists the same row (`ticket-rows.ts`): the place's photo, what it is, the place and one fact, the signed amount over its status box. Rows sit under **Today** and **Earlier**, newest first, with anything still under way on top.
- **Bookings** (the first tile of Me, `/me/bookings`) holds the reservation tickets. A `/me/reservations` link lands there, and each reservation opens at `/reservations/<id>`.
- **Where the rows come from.** Visits come from `consumer-visits-list`, newest first, with Load more; until every page is read, All hides anything older than the oldest visit it holds, so a new page never lands between rows. Vouchers, Gifts and the payments shown on Visits come from the one wallet read, `consumer-wallet-get`. Bids come from `consumer-bids-list`.
- **One meal, one ticket.** A payment that paid a visit is written on that visit. A payment that paid no visit is a row of its own and opens its receipt (`/pay/receipt`).
- **Empty tabs** show their icon, one line and the one action that fills them.
- **When the field is missing.** The server sends `ticket_status` where it can. When an answer has none, the catalog's mappers read the stored column instead (`pay_bills.status`, `wallet_purchases.status`, `wallet_gifts.status`, `reservations.status`, `wallet_bids.status`).

## Visit (`/me/visit?id=`)

A visit is a bill at a place, read by `consumer-bill-get` with `{ tab_id }`. The bill's handshake step is `tab.state` (open, sent, accepted, confirming, declined, paid, cancelled, expired). That is a step, not a status: the catalog folds open, sent, accepted and declined into one **In progress**. The flow itself: [Pay bill](../pay-bill/README.md).

- **Live** (In progress, not signing): the visit page hands over at once to Pay Bill's QR screen (`/pay/code?billId=`), which follows the bill ([Buy and pay screens](../mobile-app/buy-and-pay-screens.md)).
- **Confirming** (the waiter pressed Confirm): a spinner and "Confirming…", reading the bill every 2 seconds (`VISIT_READ_MS`) while the app is in front. After 20 seconds a line says the guest may leave.
- **Paid** (Completed): the receipt.
  - The top block: the total, the status box, the place with its photo, and the date.
  - Receipt: Bill, Tip, Total. When credit settled the bill for less, it adds Discount and You paid.
  - Paid with: credit, card and cash, each with its own state. A paid part opens its receipt.
  - "Confirmed by staff" with a green tick once the waiter signs.
  - A prepay hint when a voucher would have saved money (`prepay_tip`), which opens the place's Offers.
  - Details (ticket number, visit number with a copy button) and the Timeline. A "Typed by" line names the waiter on a bill the waiter typed.
- **Ended** (Cancelled): the guest's sentence for why it ended, from `VISIT_CANCEL_GUEST`, in English, Spanish or Portuguese ([Visit cancel reasons](../pay-bill/visit-cancel-reasons.md)). Under it goes "Nothing was paid", or a softer line when cash may have been handed over. **New ticket** opens the QR again.

The row and the page add one quiet line the status does not say: "Waiting for the bill." on an open bill, "Not paid yet." on a sent or declined one, and "Waiting for the waiter's signature." on a paid bill the waiter has not signed. The **Timeline** lists what happened, oldest first: opened, billed, chose, each part started, paid or failed, paid, confirmed by the waiter, and Expired or Cancelled at the end.

No bill earns credit back: cashback left the product on 2026-12-04, and the visit page draws no cashback panel. The server still subtracts an old bill's cashback from its prepay hint's saving (`_shared/bills/prepay-tip.ts`).

## Voucher (`/me/credit?placeId=&entry=`)

A voucher is credit bought ahead with `consumer-voucher-buy` ([Vouchers](../vouchers/README.md)). Its ticket is a line of the wallet read, found by its ledger id: `entry` names the row's id, so two same-kind movements in one millisecond (a refund's two reversals) never share an address. A link that names `<kind>.<ms>` still opens, the biggest amount winning a tie. A voucher bought under a name no longer sold still reads by that name. A voucher has no step list: its progress is two credit parts plus the status box.

- **Your credit** (`voucherParts` in `packages/place-profile/src/lib/offers.ts`):
  - **Paid**: what the guest paid. "Processing" while the card is still going through, then "Available now".
  - **Bonus**: the extra. "Available at 18:40" (the place's clock) and the time left, counted when the page opens, while it is on hold; "Available soon" once that time has passed but the server still holds it; then "Available".
  - **Total**: the two added together.
- **The bonus wait** is the voucher line's `bonus_after_sec`, shown on Admin › Offers. The server writes `bonus_available_at` when the purchase settles (`availableAtFor` in `_shared/wallet/wallet.ts`). Whether a part is on hold comes from the wallet line's own `pending`, never the phone's clock.
- **The status** follows `voucherTicketStatus`: Processing, then Paid, bonus pending until the bonus lands, then Completed; Failed when the payment did not go through; Disputed while a chargeback is open, or lost and not yet taken back; Refunded once money went back.
- **The rest of the page:** the balance at the place (Available, Pending, Spend now); the purchase number with a copy button; the two legal lines from `checkout_copy`; **Pay Bill** when credit is spendable, **Open the Loyalty Card**, and **Gift credit** when the guest may send.
- **A refunded voucher** opens a refund ticket on the same route: a timeline (Bought, Refunded), the refunded amount, the credit taken back, the refund date, and a link to the original purchase.

## Gift (`/me/gift?id=`)

A gift is credit sent to a friend ([Gifts](../gifts/README.md)). It is read from the wallet read's `gifts`, and `gift-screen.tsx` draws it as three tabs along the foot: **Send · Receive · Receipt** ("Enviar · Recibir · Recibo" in es-MX).

- **Where it opens:** an open gift opens on Receive; a taken or taken-back gift opens on Receipt. The guest can tap any tab, and **Next** moves forward until the gift's own step.
- **Send** shows the "Sent" panel with From, When and Amount.
- **Receive** shows the "Received" panel: "nobody yet" on an open gift; nobody, plus when, on a taken-back one; who took it and when on a taken one. The friend's credit lands Available at once, so a gift has no hold to show.
- **Receipt** shows the outcome sentence, then From, To and Amount.
- **The main button:** **Take back** for the sender while the gift is open (`consumer-gift-take-back`; a refusal names its reason: claimed, taken back or gone); **Open the Loyalty Card** for the friend once the gift is taken; **Done** otherwise. The Gifts tab rows carry the same Take back pill, and a wallet line that belongs to a gift forwards to this page.

## Reservation (Bookings)

A reservation page draws the happy path as a stepper in the catalog's words: **Pending → Calling → Confirmed → Completed** (`RESERVATION_FLOW` in `features/reservations/status.ts`, drawn by `LifecycleStepper`). Done steps are lit and the current one is in ink. A reservation off that path (Declined, Cancelled, Expired) draws no stepper; a banner says why instead. Once a reservation is over, the page offers **Book again** (the place's Reserve screen). The flow: [Reservations](../reservations/README.md).

Two moves come only from the clock: a pending table whose time came reads Expired, unless an open counter-offer still waits until its deadline; a confirmed table reads Completed four hours after its time.

## Bid (`/me/bid`)

A bid is a guest's offer of cash for credit, sent to the places they picked. Its ticket shows its one catalog status (Live, Paid, bonus pending, Completed, Expired, Cancelled, Failed, and, once won, Refunded or Disputed read from its purchase as a voucher's), the place, what was paid, the bonus and the credit, and a timeline Bid made → Accepted → Paid → Bonus lands; a refunded or disputed bid ends its timeline at that status, with one line on the money. Its statuses: [The bid ticket](../bids/ticket.md); its screens: [Bid Credits on the phone](../bids/mobile-app.md).
