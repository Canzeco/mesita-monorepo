# Special vouchers: what is not built

**State: built, switched off, with these parts still to do.** Special vouchers shipped in MESITA-7718, 7725, 7726 and 7727 and are off: how it works is in [Special vouchers](../vouchers/special.md). This file is the list of what is still missing. Nothing here is live, and none of it is promised.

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

Set by Pato on 2026-12-27 (MESITA-8084). Mesita Capital is one line at one price: Mesita pays 1 and receives 2 in the place's food and drinks. It is optional: a place that does not want those terms does not take it. Nothing here is built beyond what [Special vouchers](../vouchers/special.md) describes.

| | Mesita Capital |
|---|---|
| Mesita buys the place's credit at | 50% off (2x1) |
| Resold to guests as | A Special voucher |
| Guest's bonus, Small and Big | 30% and 40% |
| Cycle | One year |
| How it starts | By hand, always |

- **Mesita buys credit, not money.** One purchase is one bag of the place's credit. Small or Big come out of it as guests buy, so nothing is split ahead.
- **It is a resale.** Mesita is the seller of what it bought, and the place invoices Mesita for the bag. On a voucher the place sells itself, the place is the seller and Mesita takes its 5%. This is route A of [Money](../diagrams/money.md#what-is-proposed), not the route built today. Pato wants Mesita to be the merchant of record (2026-12-27); who must invoice the guest waits on the tax adviser (MESITA-8050).
- **It has its own agreement,** with the owner's personal guarantee; the base Merchant agreement has none. This waits on the lawyer (MESITA-8057).
- **A guest reads Special on the voucher,** never Mesita Capital.
- **Advance is gone** (2026-12-27, MESITA-8084): a weekly line, bought at 20% off and resold as the place's plain voucher, planned on 2026-12-26 and never built.

**What changes in what is built.** `special_config` holds one bonus, 33.33%, and one share for the place: the bonus becomes one for each size. `special_advances` and the place's capacity stay as they are, one line and one number. The sale runs on the place's Stripe account with Mesita's share as the fee: a resale runs on Mesita's.

**Open questions.** How big is the capacity, and who sets it? How big is the first purchase at a place? Does the place pay Mesita back in food only, or also in money: Pato's idea (2026-12-27) is half of each payment the place receives, until the purchase is covered?

**Suggestion:** the first purchase at a place is small, and the next ones grow as guests eat what Mesita bought.

## What already exists

- The tables and functions: `special_advances`, the Special columns of `wallet_purchases`, the give-back, the share owed either way.
- The sale: `consumer-voucher-buy` with `special_small` or `special_big`, behind the flag `special_vouchers` and `money_config.collect_special_share`.
- Admin's four doors and the nightly report.

## How to bring a part

Each part above is its own Linear issue. The pull request that ships one moves its facts to [Special vouchers](../vouchers/special.md) and deletes its section here; the file goes when the last section does.
