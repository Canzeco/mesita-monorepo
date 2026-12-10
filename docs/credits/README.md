# Credits

Credits is the money: how a place comes to sell prepaid credit, how a guest buys and spends it, what Mesita takes, and how a place stops. The sections follow the order a place lives it. Tickets and their statuses are on Docs › Tickets; the screens are on Docs › Apps. Every amount names its currency (MX$, US$); the ledger stores whole hundredths (centavos) and every screen formats them with `moneyLabel`. Every money table (wallet, bills, commissions, credit lines, the Credit Account, the limit defaults) stores the currency code in lower case, as Stripe sends it (`mxn`), under one CHECK `^[a-z]{3}$`; only `places.currency` is ISO upper case (`MXN`), the place's own attribute, and money functions read it through `lower()`. `wallet_place_outstanding` takes the stored case and refuses any other with 22023 rather than answer 0. Edge Functions show screens upper case.

**The words.** A guest's credit at a place is the place's debt to that guest. **Face value** is what a voucher puts on the guest's balance: price plus bonus. **Outstanding** is what counts against the limit (`wallet_place_outstanding`): the credit the place owes its guests, plus purchases still being paid while their hold lasts. A purchase still being paid counts for capacity but is not owed; the amount owed (§9) leaves it out. **Limit** is the sum of the place's approved, not-ended credit lines (`place_credit_limit`). **Available** is limit minus outstanding, never below zero and never above the limit. On the guest's side, a balance has **Available** (spendable now), **Pending** (a bonus not landed yet), **held** (credit an accepted bill or an open dispute holds) and **spendable** (Available less what is held). "Credit line" is always the place's word; "credits" is the guest's.

**The order.** A place sells credits only after three steps, in this order: Stripe Connect, a signed Credit Account, an approved credit line. The server enforces it on every door.

## Topics

- [1. Connect Stripe](connect-stripe.md)
- [2. Sign the Credit Account](sign-the-credit-account.md)
- [3. Request a credit line](request-a-credit-line.md)
- [4. Capacity](capacity.md)
- [5. Buy Credits](buy-credits.md)
- [6. Offers](offers.md)
- [7. Mesita's fee](mesitas-fee.md)
- [8. Disputes and refunds](disputes-and-refunds.md)
- [9. Closure](closure.md)
- [9b. Closure: negative balances and the staff procedures](closure-procedures.md)
- [10. Pay is waiter-led](pay-is-waiter-led.md)
- [10b. Pay Bill: the waiter's side](pay-the-waiters-side.md)
- [10c. Pay Bill: live screens and silence](pay-live-screens.md)
- [11. Sending credit](sending-credit.md)
- [12. Underneath](underneath.md)
- [13. Bids](bids.md)
- [14. For the lawyer](for-the-lawyer.md)
- [Not built, and gone](not-built-and-gone.md)
