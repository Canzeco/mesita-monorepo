# Ticket steps: how each ticket shows where it stands

A ticket is one thing the guest did that moved money or booked a table. Mesita has five ticket types (the fifth, Bids, has no phone screen yet: MESITA-6543), and each stands on exactly one status from the ticket catalog. The phone app (`apps/mobile`) draws each type's progress its own way: a stepper, a pair of credit parts, a set of tabs or a timeline. This page says what each ticket shows today and where its data comes from.

## The catalog is the one source of status words

- **Source:** `packages/place-profile/src/lib/ticket-catalog.ts`. `supabase/supabase/functions/_shared/tickets/catalog.ts` is its byte-identical copy, and the phone reads its own generated copy at `apps/mobile/src/generated/shared/lib/ticket-catalog.ts`. `deno task sync-shared` copies the file, and `sync-shared:check` plus `_shared/guards/ticket-catalog-twin.test.ts` refuse drift.
- **Types and statuses:**
  - Reservation: Pending · Calling · Confirmed · Declined · Cancelled · Expired · Completed.
  - Visit: In progress · Completed · Cancelled.
  - Voucher: Processing · Paid, bonus pending · Completed · Failed · Disputed · Refunded.
  - Gift: Sent · Received · Taken back.
- **The words stay English** in every language. They are glossary words, and `test:rules` fails a translated one.
- **One status box.** Every ticket row wears one `StatusBox` on its right, and every ticket page one under its headline: the catalog's word in the catalog's colour (green, amber, blue, grey or red).
- **The server sends the status** as `ticket_status` where it can. When an older answer has none, the catalog's mappers (`visitTicketStatus`, `voucherTicketStatus`, `giftTicketStatus`, `reservationTicketStatus`) read the stored column instead. The stored columns are `pay_bills.status`, `wallet_purchases.status`, `wallet_gifts.status` and `reservations.status`.

## Where the tickets live

- **Me › Tickets** (`/me/tickets`, `tickets-screen.tsx`) has **Visits · Vouchers · Bids · Gifts**, Bids only while the `bids` flag is on (MESITA-6543). Visits opens first. A link can pick a tab with `?tab=`.
- **Bookings** (the Bookings tab, `/bookings`) holds the reservation tickets. The old `/me/reservations` link lands there, and each reservation opens at `/reservations/<id>`.
- **Visits** comes from `consumer-visits-list`, 50 at a time, with Load more. Vouchers, Gifts and the payments on Visits come from the one wallet read, `consumer-wallet-get`. A payment that paid a visit is written on that visit, so one meal is one ticket. A payment that paid no visit is a row of its own and opens its receipt (`/pay/receipt`). Bids come from `consumer-bids-list`; a row opens its ticket at `/me/bid` ([Bid Credits on the phone](mobile-app-bids.md)).
- An empty tab shows its icon, one line and the one action that fills it.

## Visit (`/me/visit?id=`)

A visit is a bill at a place, read by `consumer-bill-get` with `{ tab_id }`. The bill's handshake step is `tab.state` (open, sent, accepted, confirming, declined, paid, cancelled, expired). It is a step, not a status. The catalog folds open, sent, accepted and declined into one **In progress**.

What the page shows at each step:

- **Live** (In progress, not signing): the visit page hands over at once to Pay Bill's QR screen (`/pay/code?billId=`), which follows the bill. Pay Bill's own screens are on [17. Buy Credits and Pay Bill on the phone](mobile-app-buy-and-pay-screens.md).
- **Confirming** (the waiter pressed Confirm): a spinner and "Confirming…", reading the bill every 2 seconds while the app is in front. After 20 seconds a line says the guest may leave.
- **Paid** (Completed): the receipt.
  - The top block: the total, the status box, the place with its photo, and the date.
  - Receipt: Bill, Tip, Total. When credit settled the bill for less, it adds Discount and You paid.
  - Paid with: credit, card and cash, each with its own state. A paid part opens its receipt.
  - "Confirmed by staff" with a green tick once the waiter signs.
  - A prepay hint when a voucher would have saved money (`prepay_tip`), which opens the place's Offers.
  - Details (ticket number, visit number with a copy button) and the Timeline. The "Typed by" line shows only on a bill the waiter typed, and none does since waiter tabs went: every bill is the guest's.
- **Ended** (Cancelled): the guest's sentence for why it ended, from `VISIT_CANCEL_GUEST`, in English, Spanish or Portuguese. Under it goes "Nothing was paid", or a softer line when cash may have been handed over. **New ticket** opens the QR again.

The row and the page add one quiet line the status does not say. On an open bill it reads "Waiting for the bill." On a sent or declined bill it reads "Not paid yet." On a paid bill the waiter has not signed yet it reads "Waiting for the waiter's signature."

The **Timeline** panel lists what happened, oldest first: opened, billed, chose, each part started, paid or failed, paid, confirmed by the waiter, and Expired or Cancelled at the end.

## Voucher (`/me/credit?placeId=&entry=`)

A voucher is a prepay bought with `consumer-voucher-buy`. Its ticket is a line of the wallet read, found by its ledger id: `entry` names the row's id, so two same-kind movements in one millisecond (a refund's two reversals) never share an address (MESITA-5989, MESITA-6106). An older link's `<kind>.<ms>` still opens, the biggest amount winning a tie. The vouchers sold are Small · Medium · Big. A voucher has no step list. Its progress is two credit parts plus the status box.

- **Your credit** (`voucherParts` in `packages/place-profile/src/lib/offers.ts`):
  - **Paid**: what the guest paid. It reads "Processing" while the card is still going through, then "Available now".
  - **Bonus**: the extra. It reads "Available at 18:40" (the place's clock) and the time left, counted when the page opens, while it is on hold, "Available soon" once that time has passed but the server still holds it, then "Available".
  - **Total**: the two added together.
- **The bonus waits** the catalog line's `bonus_after_sec`, 3 hours by default. The server writes `bonus_available_at` when the purchase settles (`availableAtFor` in `_shared/wallet/wallet.ts`).
- **Whether a part is on hold** comes from the wallet line's own `pending`, never the phone's clock.
- **The status** follows `voucherTicketStatus`:
  - Processing while the card goes through.
  - Paid, bonus pending until the bonus lands, then Completed.
  - Failed when the payment did not go through.
  - Disputed while a bank chargeback is open, or lost and not yet taken back.
  - Refunded once money went back. A part refund reads "Refunded MX\$200 of MX\$1,000".
- **The rest of the page:**
  - Your balance at the place: Available, Pending, Spend now.
  - The purchase number with a copy button.
  - The two legal lines from the wallet read's `checkout_copy`: not refundable, and the invoice comes from the place.
  - **Pay Bill** when credit is spendable, **Open the Loyalty Card**, and **Gift credit** when the guest may send.
- **A refunded voucher** opens a refund ticket on the same route. It shows a timeline (Bought, Refunded), the refunded amount, the credit taken back, the refund date, and a link to the original purchase.

On the Vouchers tab, a row whose bonus is still on hold reads **Paid, bonus pending** in blue and says when the bonus lands.

## Gift (`/me/gift?id=`)

A gift is credit sent to a friend. It is read from the wallet read's `gifts`, and `gift-screen.tsx` draws it as three tabs along the foot: **Send · Receive · Receipt** ("Enviar · Recibir · Recibo" in es-MX).

- **Where it opens:** a gift still open opens on Receive. A taken or taken-back gift opens on Receipt. The guest can tap any tab, and **Next** moves forward until the gift's own step.
- **Send:** the "Sent" panel with From, When and Amount.
- **Receive:** the "Received" panel.
  - An open gift shows "nobody yet".
  - A taken-back gift shows nobody, plus when it was taken back.
  - A taken gift shows who took it and when. If the friend's credit is still on hold, it also says when the credit is ready to spend.
- **Receipt:** the outcome sentence, then From, To and Amount.
- **The main button changes with the gift:**
  - **Take back**, for the sender while the gift is open. It calls `consumer-gift-take-back`, and a refusal names its reason: claimed, taken back or gone.
  - **Open the Loyalty Card**, for the friend once the gift is taken.
  - **Done** otherwise.
- **The Gifts tab rows** carry the same Take back pill.
- **A wallet line that belongs to a gift** forwards to this page.

## Reservation (Bookings)

A reservation page draws the happy path as a stepper in the catalog's words: **Pending → Calling → Confirmed → Completed** (`RESERVATION_FLOW`, `LifecycleStepper`). Done steps are lit and the current one is in ink.

A reservation off that path (Declined, Cancelled, Expired) draws no stepper. A banner says why instead. Once a reservation is over, the page offers **Book again** (the place's Reserve screen).

Two moves come only from the clock:

- A pending table whose time came reads Expired, unless an open counter-offer still waits until its deadline.
- A confirmed table reads Completed four hours after its time.

## History

This page once described more ticket types and steps than these four. They are gone: since 2026-12-04 Mesita only processes prepayments, so the voucher, the visit receipt and the gift are the money tickets left.

The visit page once drew a three-step cashback panel (Pay · Wait 1 hour · Get Cashback) above the receipt of an old paid bill that had earned cashback. MESITA-6507 removed it, and `consumer-bill-get` no longer sends that bill's `back` amount. Every paid visit now shows the same receipt. The server still subtracts an old bill's cashback from its prepay hint's saving.
