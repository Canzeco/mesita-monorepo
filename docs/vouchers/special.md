# Special vouchers

A Special voucher is credit a place sells out of a **forward sale**: Mesita paid the place first, for less than the credit is worth, and the place then sells that credit to its guests. On each sale Mesita takes **Mesita's share** of the price and the place keeps **Your share**. It is a purchase of future sales. The place is the seller on every charge, on its own Stripe account.

Built and **off** (MESITA-7718), the [guest side](special-for-guests.md) included: no place has an advance, and nothing is sold. This page is how it works once it is on.

## Three kinds of voucher

| Kind | Keys | What it is | Its room |
| --- | --- | --- | --- |
| **Standard** | `voucher_200`, `voucher_1000`, `voucher_5000` | Buy Credits: the place sells its own credit ([Catalog and prices](catalog-and-prices.md)) | The balance limit ([Capacity](../credit-lines/capacity.md)) |
| **Special** | `special_small`, `special_big` | Credit sold out of a forward sale | The advance's face, inside Forward capacity |
| **Bid** | `bid` | A won bid's money ([Bids](../bids/README.md)) | The balance limit |

All three are rows of `wallet_purchases`, told apart by the `voucher` column. One helper names the kind everywhere: `voucherKindOf` in TypeScript (`_shared/wallet/money-state.ts`, and its twins) and `internal.voucher_is_special` in SQL. Credit of any kind is spent the same way, by paying the bill.

## Words

- **Forward sale** (`special_advances`): one payment Mesita made to a place, outside Mesita, and the credit the place sells for it.
- **Paid** (`paid_cents`): what Mesita paid the place.
- **Face** (`face_cents`): the credit the place may sell out of that advance, price plus bonus.
- **Sold** (`sold_cents`): the credit sold so far. A purchase still waiting for its payment holds its credit here too, so two guests never buy the same credit.
- **Forward capacity**: the most face a place may have open, its live `special` lines ([Balance limit](../credit-lines/README.md#two-capacities)).
- **Mesita's share**: the part of each sale's price that goes to Mesita, 90%.
- **Your share**: the part the place keeps, 10% (`place_share_bps`).
- **Give-back**: credit that returns to its advance to be sold again: all of a purchase's credit when it ends unpaid, and the credit a refund or a lost dispute takes back from the guest.
- **Left** (`left_count`): how many whole vouchers of a key the place can still sell. A voucher never spans two advances.

## Price, bonus and the share

A Special voucher sells at the price of the Standard voucher of its size: `special_small` at Small's price and `special_big` at Big's, from the same stored prices. Its bonus and the place's share are one configuration for every place, `app_config.special_config`:

| Key | Default | Meaning |
| --- | --- | --- |
| `bonus_bps` | 3333 | The bonus on the price: +33.33% |
| `place_share_bps` | 1000 | Your share of the price: 10% |

Mesita's share of a sale is `floor(price × (10000 − place_share_bps) / 10000)`: of the price only, never of the bonus, rounded down so the odd cent stays with the place. It is computed in one place, `specialShareCents` in `_shared/wallet/fee.ts`, stored on the row in `application_fee_cents` when the purchase opens, and recomputed by `wallet_open_purchase`, which refuses a row that disagrees (`share_mismatch`).

The configuration changes with one statement, in a migration:

```sql
update public.app_config
   set special_config = jsonb_build_object('bonus_bps', 3333, 'place_share_bps', 1000)
 where id = 1;
```

It never reprices a purchase that is already open: a row keeps the bonus and the share it opened with. A guest who saw the old numbers and taps after the change reads `price_changed` with the new ones.

## A worked example

Mesita pays a place MX$10,000 for a face of MX$20,000.

- One `special_small` costs MX$200 and carries MX$266.66 of credit (MX$200 plus 33.33%).
- 75 of them fit in the face: 75 × MX$266.66 = **MX$19,999.50 of credit**. The last MX$0.50 is never sold, because only whole vouchers sell.
- Guests pay 75 × MX$200 = **MX$15,000**.
- Mesita's share is 75 × MX$180 = **MX$13,500**.
- Your share is 75 × MX$20 = **MX$1,500**, on top of the MX$10,000 already paid.

## The sale

`consumer-voucher-buy` sells a Special voucher through the same door as any voucher, with these differences:

- **Alone.** One Special voucher per purchase: one unit, no other line in the basket. Anything else is 400 `special_alone`.
- **The gate first.** With the gate off the door answers 409 `special_off` before any row opens.
- **Its own room.** The balance limit is not read. Inside the place's lock `wallet_open_purchase` finds the oldest selling advance with room for the whole voucher and adds the credit to its `sold_cents`. No advance with room is 409 `special_sold_out`, with `voucher` and `left_count`. No Forward capacity, an owner who has not confirmed, a missing guarantor or a closing account is 409 `special_unavailable`.
- **It takes none of the balance limit.** Special credit is left out of the outstanding that Standard vouchers and bids are measured against (`place_standard_outstanding`). One guard covers both kinds: everything the place owes never passes the balance limit plus Forward capacity, so a Special sale past that total is 409 `place_cap` ([Capacity](../credit-lines/capacity.md#two-kinds-of-line)).
- **The guest's own limit is unchanged**: at most the credit of 10 Big vouchers at one place, whatever the kind (`guest_cap`).
- **The charge** is one PaymentIntent on the place's account. `special_big` asks the bank for 3-D Secure, as Big does.
- **Only the server opens a purchase.** `wallet_open_purchase` is granted to the service role alone (no guest or place session can call it), so the gate, the price and the share are always the Edge Function's and the lock's, never a client's.

## The two switches on the charge

| The purchase | Carries Stripe's application fee when |
| --- | --- |
| Special | `money_config.collect_special_share` is on, and only then |
| Standard or Bid | `money_config.collect_fee` is on, and only then |

Neither switch affects the other kind (`collectSwitchFor`). A Special purchase paid while its switch was off keeps the whole price at the place and stores what it owes in `share_owed_cents`; the nightly report lists it.

## When a sale is undone

- **Ended unpaid** (expired or failed): a trigger gives all of the purchase's credit back to its advance (`internal.special_give_back`, counted in `given_back_cents`). A paused advance takes it; a closed one takes nothing. A purchase under review keeps its credit until it fails or is paid.
- **Refunded or a dispute lost**: the credit taken back from the guest returns to the advance the same way. Stripe takes the guest's money from the place's balance, while Mesita still holds its share of that sale, so Mesita owes the place the matching part of it: `share_return_owed_cents`, the share × the credit reversed ÷ the credit sold, rounded down. It clears two ways. When Stripe reports the fee returned (`application_fee.refunded`, on Mesita's own account), `special_fee_refunded_apply` clears that much, once per event and never more than is owed. When Mesita pays it back by bank instead, staff record it with `admin-special-share-settle`. Nothing returns the share by itself yet ([Future](../future/special-vouchers.md)).
- **Paid late**: a purchase that had ended and then succeeds is credited, and takes its credit from the advance again even when that credit was already sold. The advance is then over its face (`over_face_cents`), and the nightly report says so.

## What the place sees

**Activity › Advances** (`business-place-advances-list`, MESITA-7762; owner and staff, while `special_vouchers` is on) lists every advance: when it was recorded, what Mesita paid, credit sold out of the face, and its state. It is apart from Payouts: Mesita pays the place's bank, never its Stripe account. A new owner reads "Former owner", not the amount, on one recorded before they signed. The bank reference and a closing reason stay with staff.

## An advance's states

`selling` → `sold_out` when not even one `special_small` fits → `selling` again on a give-back. Staff can make it `paused` (it sells nothing and still takes give-backs) and resume it, or `closed`, which is final: it sells nothing, takes no give-back, and the face left is no longer sold. Ending the Commerce account closes its advances first. What was paid, the face, the currency and the reference never change.

## What is shown, and to whom

Special is listed and sold only while **both** are on: the flag `special_vouchers` and `money_config.collect_special_share`. That is the gate.

A read returns Special rows only to a client that sends `special: true`, and only while the gate is on. Every other client gets the answer from before Special.

| Door | With `special: true` and the gate on |
| --- | --- |
| `consumer-vouchers-list` | `money.special.offers`: each key's price, bonus, credit, `left_count`, `on_sale` and `reason` |
| `consumer-voucher-purchase-get` | A Special purchase, with `voucher_kind: "special"`. Otherwise 404 |
| `consumer-wallet-get` | A Special purchase's line carries its own key and `voucher_kind`. Otherwise the line carries the Standard key of the same price: credit a guest holds is never hidden |
| `business-payments-get` | Special sales in the ledger's rows and sums, with `voucher_kind`, and the `special` block Business draws ([Payments](../business-app/payments.md#special)). Otherwise neither |
| `business-place-monitor-list` | Each Vouchers row's `voucher_kind`. Otherwise absent |

Admin's lists do not filter by kind yet.

## Admin's doors

Four Edge Functions, super-admins only. Each answers 409 `special_off` while the flag is off. None moves money: they record what was paid outside Mesita. A bank reference is stored and never logged.

| Door | What it does |
| --- | --- |
| `admin-special-advances-list` | One place's advances, or every place's: each advance with its purchases, and each place's Forward capacity, what uses it, and what is owed either way |
| `admin-special-advance-record` | Stores an advance Mesita paid: `paid_cents`, `face_cents` (left out: twice what was paid), `paid_reference`. Refused without a live `special` line, when the face does not fit in the Forward capacity left (`special_limit_exceeded`), and when the same reference was already recorded for the place (`duplicate_reference`) |
| `admin-special-advance-status` | Pauses, resumes or closes one advance. Closing needs a reason |
| `admin-special-share-settle` | Stores that Mesita paid a place back the share it was owed on one purchase: `purchase_id`, `reference` and `expected_cents`, the amount the admin confirmed. Refused, with nothing written, when that is no longer what is owed (`amount_changed`) |

## The nightly report

`cron-wallet-reconcile` adds four read-only lists to its log and its answer (`special`): Special purchases that ended without their give-back, advances sold past their face, each place's open total of share it is owed back, and Special purchases paid without Mesita's share.

## Switching it on, in test mode

The two switches are migrations; the capacity and the advance are done in Admin › Approvals.

1. The place has a live `special` line: its Forward capacity ([Approvals](../credit-lines/staff-decision.md)).
2. A migration turns the flag on: `feature_flags || '{"special_vouchers": true}'` ([Feature flags](../operations/feature-flags.md)).
3. With the flag on, staff record the advance in Admin › Approvals (`admin-special-advance-record`).
4. A migration turns the share switch on: `money_config || '{"collect_special_share": true}'`. From here Special is listed and sold.
5. A client sends `special: true`: the guest's phone app, the Business console and the Business phone app do.

To stop, turn `collect_special_share` off: nothing Special is listed or sold, and credit already bought stays the guests'.

## Who carries a loss at Stripe

Every place's connected account is created with one controller setting, `CONNECT_CONTROLLER` in `_shared/business/payments-connect.ts`: `losses.payments` is `stripe`, `requirement_collection` is `stripe`, and the account pays Stripe's fees. A refund or a lost dispute comes off the place's Stripe balance, and a negative balance the place cannot cover is Stripe's loss, not Mesita's. `debit_negative_balances` is set nowhere. The setting is fixed when an account is created and is pinned by `_shared/business/payments.test.ts`.

For Special this matters more than for Standard: Mesita has already paid the advance, so a refunded sale costs Mesita its share while the advance stays paid. That is why the share owed back is tracked per purchase and why a person reviews it.

Tested by `_shared/wallet/special.test.ts` (Deno) and the pgTAP files of MESITA-7718.
