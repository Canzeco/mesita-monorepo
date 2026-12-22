# Special vouchers: what is not built

**State: built, switched off, with these parts still to do.** The server for Special vouchers shipped in MESITA-7718 and is off: how it works is in [Special vouchers](../vouchers/special.md). This file is the list of what that server does not do. Nothing here is live, and none of it is promised.

## The screens

No screen shows Special. The server answers Special rows only to a client that sends `special: true`, and no shipped client sends it. Three pieces follow the server:

- **Admin**: record an advance, pause or close it, read each place's Special capacity and what is owed either way. The four doors exist (`admin-special-*`); the page does not.
- **Business**: the place's Menu Advance, what it has sold and Your share.
- **Guests**: the phone's Buy Credits screen shows and sells Special, and sends `special: true` (MESITA-7727, [Special vouchers](../vouchers/special-for-guests.md)). Still to do: Special on Home, Search and map cards, on the Pay › Buy Credits list of places and on the place screen's Buy Bonus button, which read `consumer-place-get` and the list rows, and neither carries Special; the kind on a guest's ticket (the app does not send `special: true` on `consumer-wallet-get`, so a Special purchase reads "Voucher" and one still processing is not listed); and the web twin of the rows in `packages/place-profile`, which no app mounts.

Until those ship, Admin's lists and the Business Monitor show a Special purchase like any other voucher.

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

## What already exists

- The tables and functions: `special_advances`, the Special columns of `wallet_purchases`, the give-back, the share owed either way.
- The sale: `consumer-voucher-buy` with `special_small` or `special_big`, behind the flag `special_vouchers` and `money_config.collect_special_share`.
- Admin's four doors and the nightly report.

## How to bring a part

Each part above is its own Linear issue. The pull request that ships one moves its facts to [Special vouchers](../vouchers/special.md) and deletes its section here; the file goes when the last section does.
