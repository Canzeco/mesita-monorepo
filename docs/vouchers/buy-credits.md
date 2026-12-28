# Buy Credits: how a purchase runs

A guest buys vouchers in the phone app, one charge per basket, on the place's own Stripe account. The paid part is spendable at once; the bonus lands three hours later. This file follows one purchase from the tap to the credit, with every gate and refusal, then the Pay Bill offer that sells a voucher at the table.

## Where a guest buys

- **Only in the phone app**, signed in. The guest web (mesita.ai) is browse-only: a place card's green **Discounts** button there leads to the app's download page ([Guest web](../guest-web/README.md)).
- **The entry points**: the Pay tab's **Buy Credits** tile (every place, those that sell more and are near ranked first: [the two money lists](../discovery/lanes-and-feeds.md#the-two-money-lists)), a place's **Buy Credits** button, the place card's preview, and the Pay Bill offer. Each lands on the place's **Offers page**, which is the checkout: pick a voucher and how many of it, 1 to 5, then the green button "Pay MX$2,000" ([Offers › The Offers page](../offers/the-offers-page.md)). Where the place takes bids, the page's third choice is **Bid**, which opens Send a bid ([Bids](../bids/mobile-app.md), MESITA-7775).
- **The native checkout** (`features/pay/screens/buy-screen.tsx`) shows the voucher and its quantity, the total amounts as the server priced them, the saved card ("Pay with …") and the Pay button; where the phone's wallet is ready and the server allows it, an Apple Pay or Google Pay button pays the same voucher. A guest with no saved card adds one first. The screens are [Mobile app › The money screens](../mobile-app/buy-and-pay-screens.md).

## The buy door

A purchase started in the browser is [Buy Credits on the web](buy-on-the-web.md).

`consumer-voucher-buy` takes `{ place_id, items: [{ voucher, qty, expected_cents }], request_id, card_pm_id }` (or `express: true` in place of the card), and runs its gates in this order:

1. **The body** (400 `bad_body` with the field). A basket lists each voucher once, Small, Medium or Big, with a quantity from 1 to 5; `expected_cents` is one unit's. The phone sends one voucher at a time. A retired key answers 409 `voucher_retired`. Without a card or express, 409 `card_required`.
2. **The place is active** (else 404).
3. **The replay.** The same `request_id` again (a retry after a lost answer, or after a bank check) runs no other gate: it reads where its PaymentIntent stands and answers that. It never opens a second charge.
4. **The express kill switch**: with `money_config.express_wallets` empty, an express buy answers 409 `disabled`.
5. **Each voucher's offer gates** (`buyRefusal` in `_shared/wallet/voucher-open.ts`): off sale or switched off (`not_available`), no Stripe account (`no_account`), the place's currency not sold or its account settling in another (`currency_mismatch`), Mesita's buying pause (`paused`), below Stripe's minimum (`below_minimum`).
6. **Prices as shown**: any line whose `expected_cents` differs from today's price and credit answers 409 `price_changed` with the current lines.
7. **The daily limit**: one slot, whatever the quantity, of the guest's voucher purchases for a rolling 24 hours (`voucher_buys_per_guest_day` in `app_limits`, a tunable on Admin › Limits). Past it, 429 `daily_limit` with `retry_at`, and the app says when buying opens again. A tap that ends with no purchase row of its own gives its slot back.
8. **The card is the guest's own**, saved on their Stripe customer (404 `card_not_found` otherwise).
9. **The rows open** in one database call, `wallet_open_purchase`, under the place's advisory lock: one `opening` row per unit (the lead under `request_id`, followers pointing to it), each storing its price, bonus, fee and pay window, written only if the place's outstanding plus the basket's face value stays within its limit (409 `place_cap` otherwise) and what the guest holds there stays within 10 Big vouchers of credit (409 `guest_cap`, [One guest's limit](../credits/the-order-and-the-fee.md)).
10. **One PaymentIntent** for the whole basket on the place's connected account: a direct charge, carrying Mesita's 5% as its application fee when `money_config.collect_fee` is on ([Mesita's fee](../pricing/mesitas-fee.md)). A card saved on Mesita's platform customer is copied to the place's account first. A basket with a Big asks for 3-D Secure.

**One open purchase per guest, place and basket.** While the guest's purchase of the same vouchers at the place is still being paid, or is under review and was never paid (for 24 hours from its creation), a new `request_id` opens nothing: the answer is that purchase, `resumed: true` (and `earlier: true` when it already had its PaymentIntent), with `charged_card { brand, last4 }` when Stripe shows its card, which the phone's alert names. After 24 hours a never-paid purchase under review blocks no more and stays on Admin › Issues › Money issues. A closed purchase never counts: the same voucher can be bought again on purpose.

**The answer** is the purchase id and the card step: `succeeded`, `processing` or `requires_action` (a bank check the app runs, then sends the same body again). An express buy answers a client secret the wallet confirms, then the app sends the same body again to settle.

## After the charge

- **Waiting.** The phone reads the purchase's status (`consumer-voucher-purchase-get`) every 2 seconds for up to a minute, or once on the guest's live `purchase` event with Realtime on. Only a paid purchase leaves for the place's Loyalty Card; an undecided one keeps the screen and its request id. A purchase under review is never shown as bought. Whatever the buy screen last showed, Tickets › Vouchers keeps a Processing or Failed row for a purchase with no credit ([The voucher ticket](ticket.md)).
- **Settling.** The Connect webhook (`webhook-stripe-event`) settles the money; the 5-minute cron (`cron-wallet-settle`) and the Wallet read are the backstop ([Credits › The ledger](../credits/the-ledger.md)). `wallet_credit_purchase` writes the credit once.
- **Under review, never paid.** The cron gives up on a purchase it could not settle in 4 hours (`needs_review`). For 7 days after the purchase opened, each tick reads such a purchase's PaymentIntent again (`settleReviewRow` in `_shared/bills/settle-cron.ts`, up to `settle_rows` a tick, newest first, only rows with nothing uncovered): Stripe says `canceled`, the purchase is closed `failed` (nothing was charged, its ticket reads Failed); `requires_payment_method` (the card was refused and nobody retried), the PaymentIntent is cancelled first and the purchase closed only when Stripe answers canceled; `succeeded`, it is credited. Anything else (processing, a bank check, a PaymentIntent Stripe does not know), and every one older than 7 days, stays on Admin › Issues › Money issues for staff.
- **Paid now, bonus later.** What the guest paid is Available at once (`available_after_sec` 0). The bonus is a Pending entry that turns Available `bonus_after_sec` later, 3 hours for every voucher (`BONUS_WAIT_SEC`). So a voucher bought at the table can pay that bill, but its bonus cannot.
- **The pay window.** A purchase holds its room on the place's limit for its pay window (`money_config.guest_pay_window_minutes`, stored on the row when it opens) plus 20 minutes. A purchase never paid in that time stops holding the room; the purchase itself ends `failed` through the settle cron (or `expired` only when a Stripe Checkout page timed out), and its ticket reads Failed.
- **The guest is told twice.** When the credit is written: "MX$2,000 in credits at (place). Bonus of MX$200 in 3 hours." (kind `credit_arrived`, written in the crediting transaction, push switch `voucher_principal_credited`). When the bonus lands: "MX$200 is ready to spend" (kind `credit_ready`, written by the settle cron, push switch `bonus_credited`). Each is a Me › Notifications row and a push in the device's language ([Notifications](../notifications/README.md)). A basket is one notice for its charge. A failed or refunded purchase tells nothing.
- **Charged twice.** If a purchase under review for more than 24 hours, which no longer blocks a new one, later succeeds after the guest bought again, the guest is charged twice and each charge is credited; Money issues shows it. Until then the guest sees it on Tickets › Vouchers as Processing ([The voucher ticket](ticket.md)).

## A purchase still undecided: what is true

A guest can be mid-purchase when the app closes, an answer is lost, or Payments is switched off ([Capabilities](../admins/capabilities.md)). The server says what happened to the money; the phone never decides it from a switch it remembers (MESITA-7728).

- **The check.** `consumer-voucher-purchase-get` with `check: true` reads the purchase and, while it is open, its PaymentIntent. It writes nothing: no credit, no release, no bill re-priced (`_shared/wallet/purchase-check.ts`). The answer adds `payment`, `can_finish` and `can_buy_again`, the same with Payments on or off. Without `check` the read settles, as before.
- **Four states**, one text each, in English and Spanish (`pay.truth.*`):

| `payment` | When | The guest reads |
| --- | --- | --- |
| `confirmed` | Charged, and the credit is written | Paid |
| `charged` | Stripe took the money; the receiver or the cron writes the credit | Charged. Your Credits are on the way |
| `not_charged` | Failed, expired, cancelled, a declined saved card, or still waiting on the guest's bank or wallet | You were not charged |
| `unknown` | The bank is deciding, Stripe could not be read, no PaymentIntent yet, or the purchase is under review and never paid | Mesita is checking |

- **What may be tapped.** `can_finish` (only with `not_charged`): the purchase waits on the guest, and Finish payment re-sends its own request id with the card it started with; a wallet purchase, a `resumed` twin (its row keeps another request id), or a phone that lost the id, draws Check again. Held request ids are the signed-in guest's and go at sign-out. `can_buy_again`: the purchase ended unpaid and the server read Payments on. In `charged` and `unknown` nothing on the screen pays, by card or by wallet; Check again only reads. One pure function, `features/pay/pay-truth.ts`, maps any answer (an older server's, a broken one, none) to a state and its one button.
- **Where.** The buy screen, when its status reads run out or it opens again on a purchase left undecided; and the purchase's ticket in Tickets › Vouchers, which is where a guest who closed the app finds the same truth.
- **Payments off.** A `request_id` whose purchase already has its PaymentIntent is still answered from that purchase (the replay), so a bank check can be finished; a new one, or one still `opening` with no PaymentIntent, is 404 `not_available` before any row or charge (`heldPurchaseDoor`). The receiver and the crons read no switch, so a payment taken still lands. The phone keeps the buy screen for a guest mid-purchase, and Me keeps Tickets while a purchase is undecided.

Pinned by `_shared/wallet/payments-off.test.ts` and `pay-truth.test.ts`.

## The Pay Bill offer

When a bill arrives at the table, the guest's payment view may show one optional box: prepay a voucher that covers what is left to pay (the bill before tip, less spendable credit). It offers the smallest voucher on sale whose price covers the remainder, Small, Medium or Big, and only when that price is at most twice the remainder (`pickBillOffer` in `packages/place-profile/src/bill-offer.ts`, `BILL_OFFER_MAX_MULTIPLE` 2). A bill with MX$300 left gets Medium (MX$500). A bill with MX$600 left gets no box: Medium does not cover it and Big is more than twice. If the buy door answers `place_cap`, the box tries the next larger voucher once, then hides. The buy carries `origin: "pay_bill"`.

While that purchase processes, Pay is locked. "Pay at the table instead" calls `consumer-voucher-cancel`, which cancels the PaymentIntent on the place's account first and releases the row only once Stripe says it is canceled, so the guest never pays the bill twice; a PaymentIntent that already succeeded is credited and applied to the bill instead. A paid Prepay re-prices the guest's live bill at once. How the bill itself is paid is [Pay bill](../pay-bill/README.md).

## Stopping sales

- `money_config.buying_paused` stops every sale at every place (`paused`).
- An owner switches a voucher off; Mesita can switch all of a place's vouchers off above the owner ([Offers › Turning offers on](../offers/turning-offers-on.md)).
- Settling never stops: a purchase already charged is credited whatever the switches read by then.
