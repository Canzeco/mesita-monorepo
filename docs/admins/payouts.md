# Refunds

**Revisions › Refunds** (`/refunds`) is the list of items Mesita has to pay (Pato, 2026-12-18, MESITA-7449): the credit consumers held at a place whose Commerce account ended. Nothing is ever paid by itself. It was a tab of Issues; its old addresses redirect. `admin-payouts-get` and `admin-payouts-pay` still take `page: referrals`, and no page sends it.

An item is ready when two things are true: the place has paid its whole debt, and the consumer has added a bank account on their Refund ticket. The place's own payment needs no revision: paid by card, it settles the account by itself ([Pay the debt](../credit-lines/pay-the-debt.md)).

**It is built and closed.** The flag `global_payouts` is off, so the list shows who is owed, the top of the page says payouts are not open yet, and Pay is disabled. What opens them is in [Paying people in their bank](../disputes-and-refunds/paying-people.md).

## What the page shows

One table, with a search, what can be paid first. Each row has the consumer (name and guest number), its State, the amount, the place, the day its account ended, details, and one button.

| State | What it means | Button |
| --- | --- | --- |
| To pay | The place paid and the consumer has a bank account | Pay |
| Problem | Mesita has to act; Details says why | Review |
| Sent | Stripe has it | none |
| Paid | The last 100 | none |

A refund that still waits, for the place, a bank account or Stripe's clearing, or one whose debt [could not be recovered](../credit-lines/collection.md#when-the-money-cannot-be-recovered), is not listed: the server still answers it, and the consumer sees which on their ticket.

A notice above the table says when payouts are closed and why, when Stripe is in test mode, and when the Refunds Stripe account holds less than what is ready needs. That account is its own, read from Stripe on each load; the estimate is at the day's ECB rate, and Mesita adds the money in Stripe. No bank detail is ever shown: Mesita has none.

## Paying

Pay opens a dialog with the person and the amount, and Pay there sends it. One press pays one row, and a notice says what came of it.

- **The amount comes from the server's own rows.** What the admin saw is sent along only to compare: when it is not the amount now, that row is refused (`changed`) and says the new one.
- **Never twice.** Each row has its own request id. While nobody knows whether a row was paid, the page keeps the id, and the next press finds that same payment. Two admins pressing at once send one.
- **A Refund is paid only from what its own restaurant paid.** The database refuses it while that account is not settled, whatever the other restaurants paid.
- **Once sent it cannot be taken back.**

On a problem row, Review offers:

- **Try again** pays again what failed, or asks Stripe about a payment it never confirmed.
- **Cancel payment** takes back a payment that failed, so it stands as owed again. One on its way or paid cannot be canceled.
- A payment Stripe has not confirmed in 29 days has no button: a person looks for it in Stripe.

Who pressed is on the payout (`payouts.pressed_by`), and every press of Pay or Cancel, refused ones too, is one row of `admin_operator_events`. A bad request, or any press while the flag is off, is refused before that and writes nothing.

## The functions

All three are for super admins only.

| Function | Body | Answers |
| --- | --- | --- |
| `admin-payouts-get` | `page`: `refunds` or `referrals` | the rows, the totals and `money`. Works with the flag off |
| `admin-payouts-pay` | `page` and 1 to 10 `rows`, each with `request_id`, `expected_cents` and what it pays: `refund_id`, or `consumer_id` and `currency` | one result per row. 404 `not_available` with the flag off |
| `admin-payout-cancel` | `payout_id` | 409 `not_failed` unless the payment failed. 404 `not_available` with the flag off |

The code is `_shared/admin/payouts-list.ts` and `_shared/admin/payouts-pay.ts`, over `payRefund` and `payCommissions`; the page is `apps/web-admin/src/app/(app)/refunds/`. Pinned by the test beside each.
