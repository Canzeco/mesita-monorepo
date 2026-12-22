# Special vouchers for guests

**A guest sees a Special voucher only on a place's Buy Credits screen in the phone app, as a gold card with "N left", and buys one at a time.** What a Special voucher is, its price and what happens to the money are in [Special vouchers](special.md). Nothing here shows while the gate is off (the flag `special_vouchers` and `money_config.collect_special_share`): the server sends no Special row, and every screen is the one it was before (MESITA-7727).

## What a guest sees and does

Only the phone app sells, on a place's Buy Credits screen (`features/place/screens/offers-screen.tsx`). The guest web is browse only and shows nothing Special.

- **Asking.** The app sends `special: true` on `consumer-vouchers-list` (`getPlaceMoney`) and on `consumer-voucher-purchase-get`. The place read (`consumer-place-get`) carries no Special, so the screen reads the vouchers list beside it (`usePlaceSpecial`).
- **The row.** Each Special voucher the server lists on sale is one more card under Small and Big, named **Special Small** or **Special Big**: the same three lines ("Pay MX$200", "Get MX$200 right now", "Get MX$66.66 in 3 hours"), the bonus percent in the dark square, and one more line, **"75 left"** (`left_count`, worded by `specialLeftWords`; no line when the server could not count). The card is gold ([the design system](../design/design-system.md)).
- **What is not drawn.** A row that is off, paused or sold out is not drawn at all (`specialRows`): a place with no advance answers "sold out" for both keys, so drawing it would put a dead card on every place. With the gate off the answer has no `special` block, and the screen is the one it was before.
- **One at a time.** A Special voucher is picked like any other, but the quantity stepper goes away and the buy sends one unit, alone (`specialPick`, `buyUnits`). A Standard voucher the guest can buy is picked on open before a Special one.
- **The guest's own limit.** A row on sale that the guest cannot hold (`max_qty` 0) stays, grey, with "Over what you can hold here".
- **Paying** is the same checkout: the saved card, or Apple Pay or Google Pay. The price is the row's own, sent back as `expected_cents`.
- **A refusal lists again and never pays again.** `special_sold_out` reads "Not that many left here. Go back to see what is left."; `special_unavailable` and `special_off` read that the place, or Mesita, is not selling Special now; `special_alone` reads that it is bought one at a time. On each the app reads the vouchers list again, so the row shows what is left or goes away, and the Pay button is off while no row is on sale. The app sends no second buy by itself (`specialRefusalStep`).
- **After.** The credit is spent like any credit. The `credit_arrived` and `credit_ready` notifications are the same ones; a ticket reads "Voucher". The Reward QR and the Pay Bill QR are untouched: buying never stamps a reward.

Not shown yet: Home, Search and map cards, the Pay › Buy Credits list of places and the place screen's Buy Bonus button read the list rows and the place read, which carry no Special ([Future](../future/special-vouchers.md#the-screens)).

## The words

A guest reads "Special Small", "Special Big" and "75 left" ("Quedan 75" in Spanish; "Special", "Small" and "Big" stay English). The names and the count are in the place screen package's catalog (`wordSpecialSmall`, `wordSpecialBig`, `specialLeft`, `specialLeftOne`); the refusal lines are `pay.buyRefusal.special_*` in the phone's catalog, in English and es-MX.

## Tests

`features/pay/special-buy.test.ts` and `features/place/pay-pick.test.ts` in `apps/mobile`: a Special buy sends exactly one unit with the Special key, by card and by wallet; a refusal lists again and never retries the charge; with no Special row from the server nothing is picked or drawn.
