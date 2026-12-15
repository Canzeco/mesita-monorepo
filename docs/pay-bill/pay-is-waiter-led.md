# How a bill is paid

Pay Bill is waiter-led: the guest shows a QR, the waiter scans it and types the bill, the guest answers on their own phone, and the waiter confirms. Two taps settle a bill, the guest's Pay and the waiter's Receive, in either order on the same version of the bill; the second one spends the guest's credit. Credit pays the bill first, never the tip; the rest is paid at the table (cash or the place's own terminal) or, where the place turned it on, by card through Mesita ([Paying by card through Mesita](paying-by-card.md)). A bill paid with credit or at the table carries no Mesita fee; the card part paid through Mesita owes 5%, never of the tip, taken at the charge as Stripe's application fee. No bill earns cashback. Every bill lives on one 10-minute clock.

## The steps

QR, Guest, Bill, Payment, Receipt. The guest's phone names four of them in its header, QR · Bill · Payment · Receipt; the guest check is the waiter's alone.

1. **QR.** The guest opens Pay Bill for a place on the phone and shows one QR. `consumer-pay-code-get` mints it (`mint: true`) and is also the guest's poll. `pay_codes` holds the QR's token hashes, place, expiry and scan time, and nothing the waiter types.
2. **Scan.** The waiter scans the QR with a phone the owner paired with the place ([Paired waiter phones](the-waiters-side.md#paired-waiter-phones)); it opens Mesita Service at `/pay/<token>`. `service-sign-in` trades the QR and the phone's pairing key for a 3-hour scan token for that place ([The waiter's key and cancel](the-waiters-side.md)), and `service-bill-open` (`pay_bill_open`) writes the bill. The clock starts here.
3. **Guest.** Every checkout opens on "Is this your guest?" with the guest's photo and first name. The keypad opens only after "Yes, this is my guest" (`GuestCheck` in `apps/web-service/src/components/BillEntry.tsx`). No switch skips it. "Not this guest" ends the checkout with the reason `not_same_person`.
4. **Bill.** The waiter types the bill and the tip. The digits reach the guest's screen live as `typing` events on the bill's Realtime topic, display only ([Live screens and silence](live-screens.md)). Send bill (`service-bill-send`, `pay_bill_send`) sends it; the same door carries an edit until the guest pays. Once sent, the waiter sees what to collect at the table and how much credit the bill uses; the waiter never sees the guest's balance.
5. **Payment.** The guest answers with `consumer-bill-answer`: **Pay** (`accept`, `pay_bill_accept`, on the version on screen), **Wrong amount** (`decline`, back to the waiter to fix), **Not my bill** (`not_mine`, ends the checkout, kills that QR and shows a new one) or **Cancel** (`cancel`); the last two ask first. Before Pay, one optional line may offer a voucher that covers what is left to pay (below). The waiter taps **Receive** (`service-bill-close`, `receive`, `pay_bill_receive`), and may take it back (`unreceive`) until the guest pays.
6. **Receipt.** When both taps are in, `pay_bill_pay` pays the bill and both screens show it paid, the phone until the guest taps Done or See ticket; the waiter's page shows the receipt and Done. The ticket is Completed ([The visit ticket](visit-ticket.md)).

A place's owner can also mark a guest's outside amount received from Business (`business-cash-receive`); it reaches the same `pay_bill_pay`.

## A guest is never their own waiter

The guest's phone holds its own QR token, and the waiter's doors sign no one in, so nothing but the waiter's page stood between a guest and the waiter's side of their own bill: open it on their own QR, send any amount, Pay, then Receive, and get a Paid receipt and a Visits row for money nobody collected. Every waiter door that writes a bill (`service-sign-in`, `service-bill-open`, `service-bill-send`, `service-bill-close`) now runs `ownBillRefusal` in `_shared/bills/pay-bill-staff.ts`: a call that carries a person's session, when that person is the guest of the QR or bill it acts on, answers 403 `own_bill` before any bill function runs. The waiter's page sends only the project key, so a real waiter costs no read and no Auth call; another person's session goes through as any waiter. `_shared/bills/own-bill.test.ts` runs the four real handlers against a fake Supabase.

A call that drops the session is closed too (MESITA-6780): `service-sign-in` gives a scan token only to a call carrying a live key of a phone the place's owner paired, so a guest holding only their own QR gets 403 `pair_needed` and can never open, send or Receive a bill. `_shared/bills/own-bill.test.ts` holds both.

## The money

- **One row per bill.** `pay_bills` is the bill from open to paid or ended, its payment included (`tender` credits · cash · card, `credit_cents`, `cash_cents`, `card_cents`, `paid_at`). Its money row is the `wallet_payments` row with its `bill_id`.
- **The hold.** When the guest pays, one `wallet_payments` row holds the credit (and records the outside part). Ending an accepted bill frees it.
- **The pay.** `pay_bill_pay` is the one function that sets a bill paid. In one transaction, under the guest's `wallet_lock` and then the place's lock, it marks the payment paid, writes one `spend` entry for the credit, sets the bill paid, and writes the guest's "paid" notification.
- **The quote reads at the clock.** Send, Pay, Receive and a re-price (`pay_bill_send`, `pay_bill_accept`, `pay_bill_receive`, `pay_bill_requote`) price the bill from the wallet at `clock_timestamp()` once the locks are held, never at the call's start. A gift sent at the same moment that won the lock first is subtracted, and Pay answers `quote_changed` instead of holding the same credit twice.
- **One open bill per guest.** A guest with another accepted bill gets `too_many_open`.
- **No cashback.** `pay_bill_pay` still carries a cashback branch, but it runs only where `place_settings.loyalty_cards` is on, and a trigger refuses turning that on (`cashback_off`). So no bill earns credit back. The place screen's wire still answers `welcome_bps` 0 only because old readers parse it.

## Prepay inside Pay Bill

On the guest's Payment step, once the bill is known and before Pay, one optional green line offers a voucher that covers what is left to pay (the bill before tip, minus spendable credit): the smallest voucher on sale whose price covers it, only when that price is at most twice the remainder. If the buy door refuses it with `place_cap`, the phone tries the next larger voucher once, then hides the line. Buy on the line opens a sheet with the price, the credits, what is left on this bill, the card it charges and the legal line; nothing is charged before its button. The rule lives once in `_shared/bills/bill-offer.ts`, copied byte for byte to `packages/place-profile/src/bill-offer.ts` and the phone. While a Prepay is processing, a card Pay waits.

## Ten minutes

A bill ends at `deadline_at`, its opening plus 10 minutes (`TICKET_MIN` in `_shared/bills/pay-bill.ts`); the clock never moves. Every ending without payment goes through `pay_bill_end` (via `endTicket`): the guest's Cancel, the waiter's ✕, the clock, or a silent side. A payment already going through (`charging_at` set) is never ended; it finishes. A bill read past its clock reads Cancelled (Timed out) even before anything writes it.

**The sweep.** `cron-bills-sweep` runs every minute and ends every bill past its clock or whose side went silent, through `pay_bill_end`. It then answers and stays on in the background until just before the next tick (`followBillsDue` in `_shared/bills/sweep-cron.ts`: up to 55 s and 30 sweeps), waking at the next bill's due moment (`nextBillDueMs`) plus half a second. So a bill ends within about a second of its stated time, and a held credit is freed with it. Each place hears one `{ kind: "bill" }` message per tick, not one per bill.

## Where checkout is on

A place has checkout on when it is active and neither Mesita's `admin_pay_off` nor the owner's Pay Bill switch (`cash_payments`) is off (`checkoutOk`, `payBillOffBy`). The Pay list (`consumer-pay-places-list`) answers `checkout_ok` and lists checkout places first, then orders by the Pay Bill lane ([Lanes and feeds › The two payment lanes](../discovery/lanes-and-feeds.md#the-two-payment-lanes)); Pay Bill's search asks the same list, so a hit without checkout reads a grey "No checkout here". A switch moved since the read is still refused at `service-bill-open` (409 `pay_off`). `moneyState`'s `pay` follows the same rule: where Pay Bill is off it reads `none`.

## Limits

- **Per guest, per hour.** Before `pay_bill_open` writes a new bill it takes one slot of the named limit `pay_bill_checkouts_per_guest_hour` for the guest (`limit_take`; the number is set in the admin console, [Admin › Limits](../admins/limits.md)). Past it, the open answers `checkout_limit` with `retry_at`, writes no bill and holds no credit, and the hit is logged in `app_limit_hits`. A rescan of a bill already running takes no slot; the QR scan and Send again are both gated. The waiter page gets HTTP 429 and reads the refusal in its language. For two minutes after a refused scan, with no bill running, the guest's poll answers `checkout_limit: true` (`limitHitSince` in `_shared/core/limits.ts`, a read that takes no slot) and the QR screen shows `pay.checkoutLimit`. With the named limit off, nothing caps a single guest.
- **Per place.** A place opens at most 300 bills an hour (`too_many`).

## Code

Server: `_shared/bills/pay-bill.ts` (the state machine, `billState`, `billTicket`, the bill reads) and its siblings `pay-bill-view.ts` (both screens' reads), `pay-bill-quiet.ts` (a quiet side, its grace, `billDueMs`), `pay-bill-end.ts` (`seeBill`, `awayBill`, `endTicket`, `tellGuest`), `pay-bill-sweep.ts` (the cron's sweeps), `pay-bill-staff.ts` (`billStaff`, `ownBillRefusal`), `pay-bill-input.ts` (the pay code's keys, the doors' body reads) and `pay-bill-refusals.ts` (the Pay Bill gate, `billRefusal`), `guest-bill.ts` (the guest's doors), `close-bill.ts` (the waiter's), `tab.ts` and `tab-poll.ts` (`consumer-bill-get`), `pay-places.ts`, `sweep-cron.ts`, `bill-offer.ts`. Doors: `service-phone-pair`, `business-waiter-pair-start`, `business-waiter-phones-list`, `business-waiter-phone-remove`, `consumer-pay-code-get`, `consumer-bill-answer`, `consumer-bill-get`, `consumer-visits-list`, `consumer-pay-places-list`, `service-sign-in`, `service-bill-open`, `service-bill-send`, `service-bill-get`, `service-bill-close`, `business-cash-receive`, `cron-bills-sweep`. SQL: `pay_bill_open`, `pay_bill_send`, `pay_bill_accept`, `pay_bill_receive`, `pay_bill_requote`, `pay_bill_pay`, `pay_bill_end`. pgTAP: the `pay_bill_*` tests under `supabase/supabase/tests/database/`.
