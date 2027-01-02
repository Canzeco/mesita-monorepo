# Mesita Capital

With Mesita Capital, Mesita pays a place today for food and drinks it serves later: a **Mesita Capital purchase**. It is a purchase, never a loan. Mesita pays by bank, outside Mesita, and staff record it here.

Built and **off**: the flag `mesita_capital` is off and no place has a purchase. Recording, pausing and closing one is built, and so is what the place reads of it. **Selling to guests what Mesita bought is not built** ([the plan](../future/mesita-capital.md)). The first way to sell it, a voucher of its own called Special, was deleted before any was sold ([Gone for good](../operations/gone.md)).

## Words

- **Mesita Capital purchase**, an **advance** to staff and in code (`special_advances`): one payment Mesita made to a place, and the credit it bought.
- **Paid** (`paid_cents`): what Mesita paid the place.
- **Face** (`face_cents`): the credit Mesita bought for it, twice what was paid unless staff say otherwise.
- **Sold** (`sold_cents`): how much of the face was sold to guests. Always 0 today: nothing sells it.
- **Growth capacity**: the most face a place may have open at once, its live `special` lines ([Balance limit](README.md#two-capacities)).
- **Payee**: who was paid, always the place's own Stripe account ([The payee of an advance](advance-payee.md)).

What was paid and to whom, the face, the currency and the reference never change once recorded.

## An advance's states

`selling` (Admin reads **Open**) is the state it is recorded in. Staff can make it `paused` and resume it, or `closed`, which is final: the face left is given up and the place owes nothing for it. Ending the Partner account closes its advances first. `sold_out` is for the day something sells them.

## Admin's doors

Three Edge Functions, super-admins only, used by Admin › Approvals ([Advances](../admins/credit-lines-and-people.md#advances)). Each answers 409 `capital_off` while the flag is off. None moves money: they record what was paid outside Mesita. A bank reference is stored and never logged.

| Door | What it does |
| --- | --- |
| `admin-special-advances-list` | One place's advances, or every place's, and each place's Growth capacity and what uses it |
| `admin-special-advance-record` | Stores an advance Mesita paid: `paid_cents`, `face_cents` (left out: twice what was paid), `paid_reference`, [`payee_stripe_account_id`](advance-payee.md). Refused without a live `special` line, when the face does not fit in the Growth capacity left (`special_limit_exceeded`), and when the same reference was already recorded for the place (`duplicate_reference`) |
| `admin-special-advance-status` | Pauses, resumes or closes one advance. Closing needs a reason |

## What the place sees

- **Activity › Injections** (`business-place-advances-list`, MESITA-7762; owner and staff, while `mesita_capital` is on) lists every advance: when it was recorded, what Mesita paid, credit sold out of the face, and its state. It is apart from Payouts: Mesita pays by bank, not into Stripe. Only an advance's [payee](advance-payee.md) reads its amounts; another owner reads "Former owner" and no figure. The reference and a closing reason stay with staff.
- **Partner › Capital** ([Payments](../business-app/payments.md#mesita-capital)): Growth capacity, what is in use, and its requests.

A guest sees nothing of Mesita Capital.

## Switching it on, in test mode

1. The place has a live `special` line: its Growth capacity ([Approvals](staff-decision.md)).
2. A migration turns the flag on: `feature_flags || '{"mesita_capital": true}'` ([Feature flags](../operations/feature-flags.md)).
3. Staff record the advance in Admin › Approvals.

## What the deleted sale left

The database still holds the Special sale's SQL with no caller: `app_config.special_config`, the share and give-back columns of `wallet_purchases`, `special_share_events`, and the Special branches of `wallet_open_purchase`. All are empty, and MESITA-8254 drops them. The `special` in the names that stay (the table, the doors, the line's `kind`) is the old name of Mesita Capital.

Tested by `_shared/admin/special-advances.test.ts` (Deno) and `special_advances.test.sql` (pgTAP).
