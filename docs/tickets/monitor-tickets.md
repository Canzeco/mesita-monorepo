# Monitor and admin tickets

Business › Activity is the place's log of its visits, vouchers and gifts (the Bills, Vouchers and Gifts pages, all read through `business-place-monitor-list`); Admin › Tickets lists the same rows of every place ([System and activity](../admins/system-and-activity.md#tickets)), and Admin › Trends is Mesita's view of voucher sales. Both read tickets in [the catalog](the-catalog.md)'s words, and both open a voucher as a ticket that shows where its money went. This page covers what their Edge Functions answer and how the screens print it.

## Business › Activity answers the catalog status

Every Bills, Vouchers and Gifts row of `business-place-monitor-list` carries `ticket_status` in its payload, beside the stored `status`, and a bill also `cancel_reason` (null unless Cancelled). Monitor lists paid bills and ended ones, paid vouchers, and every gift. The Activity pages, on the web and on the phone's Business side, read both fields.

- **A SQL copy of the mappers.** Monitor's lists are built in SQL (`place_monitor_list`, `place_visit_rows`), so the database holds a SQL copy of the catalog's mappers: `ticket_visit_status`, `ticket_visit_cancel_reason` (its 5-argument form returns the stored reason and otherwise derives it; `place_monitor_list` reads it, and `place_visit_rows` lists paid bills only, which carry no reason), `ticket_voucher_status`, `ticket_gift_status`. Two tests hold the copy to the catalog: pgTAP `ticket_status.test.sql` pins every stored value of the three tables to its key, and `_shared/guards/ticket-status-sql.test.ts` runs the catalog's own mapper on the same lines and refuses a different answer.
- **Vouchers** read Paid, bonus pending until the bonus entry in the ledger lands, and Disputed by the same rule as the catalog's mapper (an open dispute on a purchase that still holds money, or a lost one on a purchase still `paid`; the pins cover each case).
- **Bills.** An ended bill reads Cancelled whatever step its status column holds, as `billState()` reads it. The table refuses the four bill rows the two rules would read differently (CHECK constraints on `pay_bills`): a paid bill that is also ended, an accepted bill with a payment going through that is also ended, `not_mine` on anything but a bill cancelled by the guest, and an `ending_at` with nobody who ended it. Only Monitor reads a visit's cancel note ([Visit cancel reasons](../pay-bill/visit-cancel-reasons.md)).

## The voucher ticket's money

Every Vouchers row of `business-place-monitor-list` also carries its money breakdown in the payload, read from the purchase row and its bonus entry and never computed from a rate:

- `paid_cents` is what the guest paid. `mesita_share_cents` is the purchase's stored `application_fee_cents` and `place_share_cents` is the rest, so the two add up to the amount paid to the centavo; both are null on a purchase stored before fees were recorded (a stored fee of 0).
- `credits_now_cents` is the price, spendable at once; `bonus_cents` lands at `bonus_available_at` (null with no bonus); `credit_line_cents` is the face value drawn from the place's balance limit, price plus bonus.
- `payment_method` is `card`, `apple_pay`, `google_pay`, or `express` until an express purchase settles.
- The numbers are the purchase's originals: a refund is still read from `refunded_cents` and the status.

The Edge Function adds the fields (`voucherBreakdown` in `_shared/business/monitor.ts`), not `place_monitor_list`.

**The Business Vouchers page's ticket** reads them: opening a Vouchers row draws two bars, what the guest paid split place / Mesita and what the place issued split credits now / bonus with the bonus's release time, each part named with its amount under the bar, then the field list and the invoice line. `voucherTicket()` in `apps/web-business/src/lib/monitor-voucher.ts` reads the payload and prints the server's figures, computing nothing; `SplitBarView` in `components/place-manage/RowModal.tsx` draws a bar. The shares read "accrued" and a refund is its own line beside them, never a net figure. Null shares draw no money bar and no share lines; a bonus with no release time reads "Release time not recorded"; a row without the breakdown opens as the table's own lines.

**Stripe reference (MESITA-8051).** A voucher's breakdown carries `payment_ref`, and a visit row carries `payment_refs`, one for each paid card part (`withVisitRefs`, a side read of `wallet_payments`; a visit no card paid has no key). The voucher ticket and the visit's breakdown print each as **Stripe reference**, on the web and the phone: it is the id the guest's ticket shows, so the place matches an invoice request to the payment in its Stripe account.

**The invoice line** is the guest's own, the stored checkout copy: a Vouchers page of `business-place-monitor-list` carries `invoice_note` = { en, es }, read through `guestCheckoutCopy` beside `refund_note`, and the ticket prints it in the owner's language (`invoiceLine()`, the browser's language), with `VOUCHER_INVOICE_LINE`, the default wording, only for an answer without it.

## Totals per currency

Monitor's Payouts and Gifts analytics name the currency of every total. `business-place-payouts-get` answers `available`, `pending`, `in_transit`, `paid`, `paid7d` and `paid30d` as lists of `{ currency, cents }`, one line per currency (`synthesizePayouts` in `_shared/business/monitor.ts`): every currency the place's Stripe balance holds, then any other currency a payout is in, with zero where a currency has nothing. A payout with no currency counts toward the payout count but adds to no total; the payout and failed counts are plain numbers. The Gifts analytics of `business-place-monitor-list` answer `claimed_value` and `waiting_value` the same way, summed per `wallet_gifts.currency` (`synthesizeGifts`; the helpers `totalsByCurrency` and `currenciesOf` live in `_shared/business/monitor-analytics.ts`). Amounts in two currencies are never added together. The Business Monitor prints one line per currency with `moneyLines()` in `apps/web-business/src/lib/monitor-format.ts`, or a dash when there is none. Bills and Vouchers analytics print in the place's currency.

## The admin voucher ticket

A voucher opens as a ticket on Admin › Tickets › Vouchers (`/tickets?tab=vouchers&ticket=<id>`, `VoucherTicketPanel.tsx`, read on the server); Admin › Trends links its newest 50 purchases there. `admin-voucher-sales-get` with `purchase_id` answers it: `breakdown` is the owner's Monitor fields from the same `withVoucherBreakdown`, and `admin` holds what only Mesita sees:

- `stripe_fee_cents`: Stripe's fee lines, tax included, as Stripe reported them, never a rate; stored on `wallet_purchases` by `recordStripeFee` in `_shared/wallet/stripe-fee.ts` when the Connect receiver credits the voucher or when staff first open the ticket; a basket spreads the charge's fee over its rows by price; null reads Not recorded.
- `stripe_fee_payer`: whose side of the charge reported it. `account` when the charge's balance transaction on the place's account carries a Stripe fee line, so Stripe took it from the place; `application` when it carries none because Mesita pays Stripe on that account, and the fee is read from the platform's side instead, the balance transaction of the charge's ApplicationFee on Mesita's own account.
- `mesita_fee_refunded_cents`: the part of Mesita's fee Stripe gave back with a refund (`fee_refunded_cents`).
- `mesita_net_cents`: the share less the fee given back, less Stripe's fee when Mesita paid it; Stripe keeps its own fee on a refund, so that line is never reduced.

Every Stripe read of the fee runs under a 4-second budget (`STRIPE_FEE_READ_MS`) unless the caller brings its own signal, so the Connect receiver never waits long on it. The ticket's bonus read carries the owner read's filters (`place_id`, `livemode`, `kind`, as `readVoucherMoney` in `_shared/business/monitor-list.ts`), so the two answers come from the same query. `business-place-monitor-list` carries none of the staff-only lines.
