# The payee of an advance

Every advance ([Special vouchers](special.md)) names who was paid. There is one payee per advance and it is always the same kind: **the place's own Stripe account** (MESITA-7767). Built with Special, and off with it.

## What is stored

Two columns of `special_advances`, both `not null`, neither ever changed afterwards (`internal.special_advances_guard`):

| Column | What it is |
| --- | --- |
| `payee_stripe_account_id` | The place's current Stripe account (`place_payment_accounts`) in the advance's Stripe mode, confirmed by the place's owner, when staff recorded the advance |
| `payee_owner_id` | The owner who held that account then |

The payee says **who** was paid: the business that holds that Stripe account. It does not say how. Recording an advance moves no money; the payment is still made by bank, outside Mesita, and named by its reference.

## The rule

- **Required.** An advance with no payee cannot be written, by any path: the column refuses it.
- **Never invented.** Admin shows the place's Stripe account and sends it with the advance. `special_advance_record` refuses one that is not the place's own. A trigger, `internal.special_advances_payee`, checks every insert again and stamps the owner, so a direct write is held to the same rule; an owner written by hand is ignored.
- **Only the place's own, current account.** Another place's account, an archived or pending one (`place_payment_accounts_other`), the place's account of the other Stripe mode and a mock account are all refused.
- **No backfill.** The migration that added the columns (`20270211230100`) refuses to run while `special_advances` holds any row, test mode included. There were none.

One function answers who a new advance would be paid to, `internal.special_payee(place, mode)`: the account and its owner, or why there is none.

## Refusals

`admin-special-advance-record` answers these, and writes nothing:

| Code | Status | When |
| --- | --- | --- |
| `payee_required` | 400 | No payee was sent |
| `no_payee_account` | 409 | The place has no real Stripe account in that mode |
| `payee_not_confirmed` | 409 | The place has no owner, or it changed hands and its new owner has not yet [kept or replaced the account](../stripe-connect/connect-stripe.md) |
| `payee_mismatch` | 409 | The payee sent is not the place's account now. The answer carries the one that is (`payee_stripe_account_id`) |

`admin-special-advances-list` carries, for each place, `payee_stripe_account_id` (who a new advance is paid to) or `payee_stop` (`no_payee_account`, `payee_not_confirmed`), and each advance's payee.

## In Admin

**Record an advance** ([Approvals](../admins/credit-lines-and-people.md#advances)) reads "Paid to" with the place's Stripe account and sends exactly that. With no payee the dialog says why and nothing is sent. When the account changes under the dialog the server refuses and the list is read again. Each row of the list shows the account it was paid to.

## Who reads the amounts

Activity › Funding ([What the place sees](special.md#what-the-place-sees)) shows an advance's amounts only to its payee: the place's owner now, when that is the stored `payee_owner_id` (`placeAdvances` in `_shared/business/advances-list.ts`). The date staff recorded it decides nothing, so a payment recorded after a place changed hands and paid to the former owner stays the former owner's.

Anyone else reads the row with no amount at all. `paid_cents`, `face_cents` and `sold_cents` are all answered `null`: "Former owner" for what was paid and "—" for the credit. The face is hidden because it is twice what was paid unless staff said otherwise, and the credit sold because it reaches the face when the advance sells out. Staff who open the page read what the owner reads. The payee's Stripe account is never sent to a place.

## On Payments

Payments' Mesita Capital card (`business-payments-get`, the `special` block) is not per advance, but it carried each open advance's face left to sell, in money ("in use") and in vouchers ("75 left"). With one unsold advance that is its face. So the same rule holds there (MESITA-7792), decided on the server in `specialUseFrom` (`_shared/business/payments-special.ts`):

While the place has an advance that is **not closed** and was paid to anyone but its owner now:

| Key | What is answered |
| --- | --- |
| `capacity` | `null`: no whole figure |
| `capacity_partial` | The limit, and what is in use **without** what that advance can still sell: the credit guests hold, the credit being paid for, and the open face of the owner's own advances |
| `offers[].left_count` | `null`: the row reads **Selling**, with no number, so a size may read Selling when it no longer fits |

The page then reads "In use: MX$5,266.66 of MX$40,000, plus what a Mesita Capital purchase paid to a former owner can still sell. That amount is theirs, so it isn't shown." It draws no bar and no "free" amount.

What does not change: the credit guests hold is always counted, whoever sold it, because the place owes that food. Selling is decided in SQL and is untouched, so the place keeps selling that advance, and a sale is refused or sold out exactly as before. A place with no owner, an owner that could not be read and an advance with no payee all read as another owner's. A closed advance sells nothing and hides nothing. A build from before this rule reads `capacity: null` as unread and draws no card.

## For guests

A guest's list (`consumer-vouchers-list`, and the buy door's own read of it) carries "75 left" too, and a new owner can open their own place in the guest app. So the same rule holds there (MESITA-7793): while the place has an advance that is not closed and was paid to anyone but its owner now, **every Special row's `left_count` is `null`**, for every guest. The field stays, so an older phone build draws the card with no count line, which is what it already drew when the server could not count.

Nothing else in the row changes. `on_sale`, `reason` (sold out included) and `max_qty` are answered from the true count, so a sold-out voucher is still not offered, and the buy door refuses it as before (`special_sold_out` carries `left_count: 0`, which is all it ever carried: one voucher is asked for at a time).

The rule is one function, `paidToAnotherOwner` (`_shared/wallet/special-payee.ts`), read by Payments and by the guest's offer (`specialOfferFrom`). The guest's read (`readFormerOwnerAdvance`) takes the place's advances and its owner now; when either cannot be read the count is hidden. A place with no open advance hides nothing.

What stays readable: that a voucher is on sale, and when it sells out. A size that no longer fits reads sold out while a smaller one sells, as for any place.

## While it deployed

A merge's migration applies minutes before its functions deploy. The function deployed before this one sent no payee; that call is answered `payee_required` and writes nothing.

Tested by `special_advances.test.sql` (pgTAP), and by `_shared/business/advances-list.test.ts`, `_shared/business/payments-special.test.ts` and `_shared/wallet/special.test.ts` (Deno).
