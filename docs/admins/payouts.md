# Payouts

Two pages where staff send people money: **Referrals** (`/payouts/referrals`), what people earned with their codes, and **Refunds** (`/payouts/refunds`), the credit guests held at a restaurant whose Commerce account ended. Each is a list of who can be paid, with a Pay button. Nothing is ever paid by itself.

**Both are built and closed.** The flag `global_payouts` is off, so the lists show who is owed, the top of the page says payouts are not open yet, and Pay is disabled. What opens them is in [Paying people in their bank](../disputes-and-refunds/paying-people.md).

## What a page shows

**Ready to pay** comes first, with:

- what is ready, one total per currency, and how many people;
- what that page's own Stripe account holds, read from Stripe each time the page loads. Refunds and Referrals have one account each, and they never mix. When Stripe does not answer it says Unknown, never zero. While payouts are closed no amount is shown and one line says why: turned off, no Stripe key, or no account set up;
- a warning when the account holds less than everything ready needs. The account holds dollars and a Refund is owed in pesos, so this is an estimate at the day's ECB rate; Stripe's own rate and fee decide. Mesita adds the money in Stripe: there is no button for it.

Then every other row, in the section where it stands. An empty section is not shown.

| Section | What it means |
| --- | --- |
| Problems | Mesita has to act. The row says why and what can be done |
| Needs bank account | The person adds one on their phone, or another one when the bank refused it |
| Clearing | Stripe has not released the money yet, with the day when there is one. A bank account that just changed waits here too, when a wait is set |
| On hold (Referrals) | A purchase is in dispute, the person owes back more than they earned, the amount is under the least Mesita sends, or an earlier payment was never confirmed |
| Waiting for the restaurant (Refunds) | The restaurant has not paid Mesita what it owes |
| Not recovered (Refunds) | Staff said the restaurant's debt [could not be recovered](../credit-lines/collection.md#when-the-money-cannot-be-recovered), with the day. Mesita does not pay it, so there is no button |
| On its way | Stripe has it |
| Paid | The last 100, newest first |

- **Referrals** has one row per person and currency: everything that can be paid, added up, with what they owe back already taken off. People, codes and each commission are in People › Referrals; the two pages link to each other.
- **Refunds** has one row per guest's [Refund](../tickets/refund.md), under its restaurant and the number of the account that ended.
- A person is their name and guest number, as in Consumers. No bank detail is ever shown: Mesita has none.
- Only the Stripe mode the server runs in is listed; in test mode a notice says so.

## Paying

Pay on a row, or tick several and press **Pay selected**. Mesita asks first, with the number of people and the total of each currency. The rows are paid one by one, and **Your last payment** says what each came to. One that fails never stops the rest.

- **The amount comes from the server's own rows.** What the admin saw is sent along only to compare: when it is not the amount now, that row is refused (`changed`) and says the new one.
- **Never twice.** Each row has its own request id. While nobody knows whether a row was paid, the page keeps the id, and the next press finds that same payment. Two admins pressing at once send one.
- **A Refund is paid only from what its own restaurant paid.** The database refuses it while that account is not settled, whatever the other restaurants paid.
- **Once sent it cannot be taken back.**

On a problem row:

- **Try again** pays again what failed, or asks Stripe about a payment it never confirmed.
- **Cancel** takes back a payment that failed, so it stands as owed again. One on its way or paid cannot be canceled.
- A payment Stripe has not confirmed in 29 days has no button: a person looks for it in Stripe.

Who pressed is on the payout (`payouts.pressed_by`), and every press of Pay or Cancel, refused ones too, is one row of `admin_operator_events`. A bad request, or any press while the flag is off, is refused before that and writes nothing.

## The functions

All three are for super admins only.

| Function | Body | Answers |
| --- | --- | --- |
| `admin-payouts-get` | `page`: `refunds` or `referrals` | the rows, the totals and `money`. Works with the flag off |
| `admin-payouts-pay` | `page` and 1 to 10 `rows`, each with `request_id`, `expected_cents` and what it pays: `refund_id`, or `consumer_id` and `currency` | one result per row. 404 `not_available` with the flag off |
| `admin-payout-cancel` | `payout_id` | 409 `not_failed` unless the payment failed. 404 `not_available` with the flag off |

The code is `_shared/admin/payouts-list.ts` and `_shared/admin/payouts-pay.ts`, over `payRefund` and `payCommissions`; the page is `apps/web-admin/src/app/(app)/payouts/`. Pinned by the test beside each.
