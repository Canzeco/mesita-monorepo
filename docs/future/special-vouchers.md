# Special vouchers: what is not built

**State: built, switched off, and no longer the plan for guests.** Since 2026-12-27 Mesita Capital resells as the place's plain vouchers ([One line, at 2x1](#one-line-at-2x1)); the parts below were written for a Special voucher a guest would see. Special vouchers shipped in MESITA-7718, 7725, 7726 and 7727 and are off: how it works is in [Special vouchers](../vouchers/special.md). This file is the list of what is still missing. Nothing here is live, and none of it is promised.

## The screens

Admin, Business and the guest's phone app show Special once it is on ([Special vouchers](../vouchers/special.md), [for guests](../vouchers/special-for-guests.md)). Still to do:

- **Admin**: settling what a place owes Mesita (only what Mesita owes the place can be settled), and Special requests in the rail's badge, which counts Prepaid ones.
- **Guests**: Special on Home, Search and map cards, on the Pay › Buy Credits list of places and on the place screen's Buy Bonus button, which read `consumer-place-get` and the list rows, and neither carries Special; the kind on a guest's ticket (`consumer-wallet-get` sends it, and the ticket still reads "Voucher"); and the web twin of the rows in `packages/place-profile`, which no app mounts.

## Automatic return of the share

When a Special sale is refunded, or a dispute is lost, Mesita owes the place back the matching part of Mesita's share (`share_return_owed_cents`). Today nothing returns it by itself. It clears in two ways: Stripe reports that the application fee was returned, or staff pay the place by bank and record it with `admin-special-share-settle`.

Built, it would be one step: when the refund lands, Mesita refunds the application fee on that charge for exactly what is owed. Stripe then reports it and the existing path clears the amount.

**Open questions.** Who starts the refund of the fee when the place made the refund in its own Stripe dashboard? Is a partial refund of an application fee allowed on a charge that was disputed? Until Stripe answers, a person reviews each one in the nightly report.

## A kind filter in Activity

Every Activity list (the guest's, the place's, Admin's) has rows of three kinds: Standard, Special and Bid. No list can be filtered by kind, and only the Business ledger and the guest's wallet carry the kind on a row (`voucher_kind`). A filter needs the kind on every list's rows first, then a control on each screen.

## A pricing editor

The bonus and the place's share are one configuration for every place, `special_config`, changed by a SQL statement in a migration. Admin › Pricing does not show it. An editor would add the two numbers to that page with the same Save, the same history and the same rule: a change never reprices a purchase already open.

**Suggestion:** build it only when the numbers have changed twice by hand.

## Continuous amounts

Special sells in two fixed sizes, at Small's and Big's prices. A guest cannot buy another amount, and the last credit of an advance that is smaller than one voucher is never sold (MX$0.50 in the worked example).

Continuous amounts would let a guest name the money, within a minimum and what the advance has left. Pato prefers continuous vouchers over Small and Big (2026-12-21). It changes the catalog, the offer read, the guest's own limit and every per-key table, for Standard vouchers too, so it is its own project.

## Route C

Today Special runs on one route: the place is the seller, the charge is on the place's Stripe account, and Mesita's share is the application fee on it. The two other routes in [Money](../diagrams/money.md#what-is-proposed) are open: Mesita reselling the credit itself (route A), and this one (route B).

Route C is a third, an idea only: Mesita pays the advance and takes its share outside the guest's charge, settled with the place in one transfer per period. The guest's charge would then carry no application fee, which Stripe has refused from a US platform on a Mexican account. It needs an agreement on how the place pays, and a way to collect when a place does not. Nothing is designed.

## One line, at 2x1

Set by Pato on 2026-12-27 (MESITA-8084, MESITA-8085). Mesita Capital is one line at one price: Mesita pays 1 and receives 2 in the place's food and drinks. It is optional: a place that does not want those terms does not take it. This is the plan; what is built is still the Special voucher of [Special vouchers](../vouchers/special.md), switched off.

| | Mesita Capital |
|---|---|
| Mesita buys the place's credit at | 50% off (2x1) |
| Resold to guests as | The same vouchers the place sells |
| Guest's bonus | The same as the place's own vouchers |
| The seller | Mesita, on its own Stripe account |
| The place pays Mesita back | In food only |
| How it starts | By hand, always |

- **No Special voucher for guests** (2026-12-27, MESITA-8085). A guest sees one voucher list at a place, with one bonus for each size, whether the credit is the place's or Mesita's. The plan before this resold Mesita's credit as a Special voucher at +30% and +40%.
- **Mesita's stock sells first.** While Mesita holds unsold credit at a place, a guest's purchase comes out of it. The place's own sales start again when it runs out.
- **Two sellers behind one button.** Mesita is the merchant of record on what it bought: the charge is on Mesita's Stripe account and all of it is Mesita's. On the place's own vouchers the place is the seller and Mesita takes its 5%. The guest holds the same credit either way; the card statement and the invoice name the seller.
- **The place repays in food only.** No money goes back to Mesita: what the place owes falls as guests spend the credit.
- **No refunds, as on every voucher.** Credit is not refundable. On its own stock Mesita answers the bank disputes; the place answers its own.
- **Mesita buys credit, not money.** One purchase is one bag of the place's credit, and the place invoices Mesita for it. This is route A of [Money](../diagrams/money.md#what-is-proposed), not the route built today. Who must invoice the guest waits on the tax adviser (MESITA-8050).
- **It has its own agreement,** with the owner's personal guarantee; the base Merchant agreement has none. This waits on the lawyer (MESITA-8057).
- **A bigger bonus is a setting, not a product.** Mesita may raise the bonus at one place when its stock there does not sell.
- **Advance is gone** (2026-12-27, MESITA-8084): a weekly line, bought at 20% off, planned on 2026-12-26 and never built.

**What changes in what is built.** The Special keys, `special_config` and its bonus are no longer what a guest buys: a sale of Mesita's stock uses the plain voucher keys and the place's bonus, and draws on `special_advances`. The sale runs on the place's Stripe account with Mesita's share as the fee: a resale runs on Mesita's. Whether the Special code is reshaped or removed is a build of its own.

**Open questions.** How big is the capacity, and who sets it? How big is the first purchase at a place? Can a Mexican guest pay Mesita's US company, or does the resale need a Mexican one?

**Suggestion:** the first purchase at a place is small, and the next ones grow as guests eat what Mesita bought.

## What already exists

- The tables and functions: `special_advances`, the Special columns of `wallet_purchases`, the give-back, the share owed either way.
- The sale: `consumer-voucher-buy` with `special_small` or `special_big`, behind the flag `special_vouchers` and `money_config.collect_special_share`.
- Admin's four doors and the nightly report.

## How to bring a part

Each part above is its own Linear issue. The pull request that ships one moves its facts to [Special vouchers](../vouchers/special.md) and deletes its section here; the file goes when the last section does.
