# Paying by card through Mesita

Where a place turns on Mesita Payments, a guest can pay the part of the bill their credit does not cover, plus the whole tip, with a saved card from their own phone instead of paying at the table. The charge is a direct charge on the place's own Stripe account, so the restaurant is merchant of record. Mesita's fee is 5% of the card part of the bill, never of the tip (card pay was built so a guest can tip by card, and the tip carries no fee): `pay_bill_accept_card` stores it on the row (`application_fee_cents`) and the card charge carries it to Mesita as Stripe's application fee when `money_config.collect_fee` is on, never billed later ([Mesita's fee](../pricing/mesitas-fee.md)). It is dormant: off at every place until its owner turns it on in Business › Payments › Pay Bill (web and phone).

## When a place takes cards

`billCardGate` in `_shared/bills/bill-card.ts` and the SQL `pay_bill_accept_card` test the same switches:

- `place_settings.pay_cards` (Mesita Payments) is on;
- `cash_payments` is on and Mesita has not held Pay Bill off (`admin_pay_off`);
- Accept Stripe Payments (`stripe_payments`) is on;
- the place's Stripe account is charging in this mode.

Otherwise the guest's card Pay answers 409 `card_off` ("This place takes the bill at the table. Pay there.") or `no_account` ("This place can't take cards yet. Pay at the table."), and the phone hides the card on that bill. Neither `pay_cards` nor `cash_payments` is the owner's to switch (Pato, 2026-12-22, MESITA-7661): the server turns both on when the place's balance limit goes live, the Payments page shows Pay Bill as Always on with no switch, and Off is refused (409 `pay_bill_always_on`, MESITA-7557), because guests who hold the place's credit spend it on the bill. Only Mesita's `admin_pay_off` stops Pay Bill at a place; a bill already open can still be paid with credit and at the table, never by card.

## The flow

The guest's Pay is `consumer-bill-answer` with `action: "accept"`, `tender: "card"` a `card_pm_id` saved on their own customer and `use_credits` (false when the guest switched their credits off: the card then pays the whole bill and tip).

1. **Hold.** `pay_bill_accept_card` holds the credit and the card part on ONE `wallet_payments` row (`part` card) and sets `charging_at`. The ticket reads confirming, so nothing ends it while Stripe works: `pay_bill_end` answers `confirming` and the sweep skips it. A card bill can outlive its ten minutes this way.
2. **Clone** the card to the place's account.
3. **Create** the PaymentIntent there unconfirmed and **name** it on the row. Only a row that names a PaymentIntent can ever be paid by it. With `collect_fee` on, the row is first marked `fee_collected = application_fee` (`markBillCardFeeAtCharge` in `bills/pay.ts`) and the PaymentIntent carries `application_fee_amount` = the stored 5%; a PaymentIntent whose fee disagrees with its row (a twin read the switch the other way) is cancelled and the row failed `fee_mismatch`, never confirmed. Off, it carries no fee.
4. **Confirm** it (`use_stripe_sdk`).

Where it lands:

- `succeeded`: `wallet_settle_payment` hands the row to `pay_bill_card_paid` (the row paid, the credit spent, then `pay_bill_pay`). The bill is paid.
- `requires_action`: the phone gets the client secret and opens the bank's check on the place's account (Stripe's SDK `handleNextAction`, `apps/mobile/shared/src/features/pay/bank-check.ts`). Every answer then reads the bill poll, which settles a charging card bill on Stripe.
- `processing`: the bill stays charging.
- a decline: the PaymentIntent is cancelled, then `pay_bill_card_failed` frees the credit and puts the bill back to `sent` at version + 1, for another card or Pay at the table. Past its clock it ends as the timer's. The phone puts a red border on that card: "Declined, not charged", with Change.

A card error from the confirm is read on Stripe again and stepped on the PaymentIntent's real status: only `requires_payment_method` is a decline; `processing` and `requires_action` keep the bill charging.

**Never two charges.** Every Stripe call is keyed on the bill's version or its row: `billcard-clone:<payment>`, `billcard-pi:<bill>:<version>`, `billcard-confirm:<payment>`. A double tap reaches one PaymentIntent. A replay that finds the PaymentIntent never confirmed (the first request died between naming and confirming) confirms it under the same key, so the phone is never handed a bank check it cannot finish. A failed card bumps the version, so a new try is a new key and a new row. A twin request still talking to Stripe answers `in_progress`.

## Settling later

Stripe's answer can come by the Connect webhook receiver, the settle cron (`cron-wallet-settle`, every 5 minutes) or the guest's poll; all three go through `wallet_settle_payment` and `wallet_release_payment`. `pay_bill_card_paid` and `pay_bill_card_failed` are replay-safe and take `pay_bill_accept`'s locks. Money for a row already let go reads `needs_review` (`late_completion`), never lost.

- **The old Checkout branch.** Nothing writes `wallet_payments.stripe_checkout_session_id` today, so the code that reads it never runs. It leaves with the column in the next change to that table, tested as money.
- **Pay another way.** A guest who leaves the bank check need not wait: `consumer-bill-answer` `{ action: "other_way" }` (`leaveBillCard` in `_shared/bills/bill-card.ts`) cancels the PaymentIntent at Stripe first and frees the credit and the bill only once Stripe says canceled. It answers `released` (the bill is `sent` again at version + 1, or ended if its ten minutes ran out), `paid` (the bank said yes first, so the payment settles) or `already` (no card is charging the bill). While Stripe is still working on the charge, or holds nothing to cancel yet, it is refused 409 `confirming` and nothing moves.
- A bank check the guest leaves and never answers for is cancelled by the settle cron ten minutes after the row opened, and the row is released only once Stripe says canceled.
- A row the cron gives up on stamps the bill `needs_review_at`; both phones read it as checking. A cancel that arrives later leaves that row and its bill alone (Mesita settles it), and a row Mesita retries that Stripe then cancels reopens the bill with `needs_review_at` cleared.

## Refusals

409 `card_minimum` for a card part under Stripe's MX$10 (`BILL_CARD_MIN_CENTS`; "Cards start at MX$10 here. Pay the rest at the table."), `nothing_to_charge` when credit covers it, plus `card_declined`, `card_needs_auth`, `quote_changed`, `too_many_open`, `in_progress`; 404 `card_not_found`; 502 `card_failed`.

## The screens

The whole screen, state by state, is [The money screens](../mobile-app/buy-and-pay-screens.md).

- **The guest.** The poll answers `card_pay` on the Method step: the place takes cards now. Under the amounts the phone lists two options, the saved card (the default one at first) and "Cash or card terminal", and one button: "Pay MX$X with card", or Continue for the table. The card is offered only from Stripe's minimum up. A paid card is the receipt at once: the waiter taps nothing.
  - **One answer.** `payChoice` (`apps/mobile/shared/src/features/pay/pay-choice.ts`) gives the options, the one on, the button, the card to send and the message; the screen draws and sends only that. It never moves to another card by itself. After a refusal nothing is on until the guest taps. The table comes on by itself only while no card was on for this bill: the place takes none, the guest has none, or the cards did not load in 3 seconds.
  - **A lost answer** (`card-charge.ts`). The same Pay is sent again when its answer is lost and when the bank's check closes, at most 3 more times, 2 seconds apart: the server answers the same payment. Still nothing: the page says "Checking your payment. Don't pay again yet." until a read that started after the loss; after 30 seconds it says to check with the waiter. A check left open reads "Your bank is asking you" and offers "Continue the bank check" and "Pay another way". A phone that no longer holds the Pay it sent (the app was closed) offers "Pay another way" after 20 seconds. A guest who comes back to a bill still confirming has its Pay asked once more, when this phone sent it.
  - **Change**, beside the saved card, opens the sheet of saved cards (`PickCardSheet`, the one a bid uses) with Add a card in it. The card picked is for this bill only, sent as `card_pm_id`; the guest's default card does not change.
  - **Add a card** opens over the bill and the new card is the one that bill uses.
  - **Reads in order** (`read-order.ts`). Each read is numbered when it starts and one older than the last applied is dropped; "Not my bill" starts over, and Paid is final.
- **The waiter.** `service-bill-get` answers `tender` (`credits` · `card` · `cash`) and, on a card bill, `card_cents` with nothing to collect. The page says "{name} is paying by card. Nothing to collect." with nothing to tap, then turns to Paid by itself; the receipt lists the card line instead of "At the table". The waiter's Receive on a card bill answers `confirming` and pays nothing: Stripe paid is paid.
- **The place.** Business › Payments' Bill row counts the card part plus the tip. Stripe's fee is stored on the bill's `wallet_payments` row by `recordStripeFee` when the receiver settles it, or on the ledger's next read.

Mesita makes no refunds. One the place makes in its own Stripe dashboard reaches Mesita as `charge.refunded` and marks the payment refunded; it returns none of Mesita's 5%. Disputes are the place's, as merchant of record ([Disputes and refunds](../disputes-and-refunds/README.md)).

Code: `_shared/bills/bill-card.ts`, `_shared/bills/settle-payment.ts`, `_shared/bills/pay.ts`; migrations `20270130160000_pay_bill_by_card.sql` and `20270130160100_pay_bill_card_failed_leaves_review.sql`; pgTAP `pay_bill_by_card.test.sql`.
