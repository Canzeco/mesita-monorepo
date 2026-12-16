# The bank account

A referrer is paid in their own bank account in Mexico. They need no Stripe account: they type the bank account once, on Stripe's own form, and Mesita sends each payout to it. The form, the `payees` row behind it and the payouts are one system shared with Refunds, described in [Paying people in their bank](../disputes-and-refunds/paying-people.md). This page says what Referrals adds.

## Becoming a referrer

A guest becomes a referrer by making a code on Me › Referrals. That writes the `partners` row (`ensurePartner` in `_shared/partners/join.ts`, the one module that writes `partners`). Making a code needs no bank account and no Stripe. A guest with no `consumers` row answers 409 `no_profile`.

## The code belongs to the person

- Having no bank account never stops a code earning. Every commission is recorded and kept ([The commission](commission.md)).
- Changing the bank account never loses a commission: what was not sent yet goes to the account in use when the payout is sent.
- There is no way to remove a bank account, only to change it.

## While bank payouts are closed

The flag `global_payouts` is off until Stripe approves Mesita. While it is off, `consumer-payout-account-start` answers 404 and nobody can add a bank account. Me › Referrals shows no button and says the commissions are kept and will be paid once bank payouts open, with no date. `consumer-partner-get` says so in one field, `payouts_open`.

`payouts_open` is true only when the flag is on **and** the Stripe mode of the payouts (`PAYMENTS_STRIPE_MODE`) is the mode commissions are earned in (`STRIPE_MODE`). A bank account added in one mode is never offered for money earned in the other.

## Adding or changing it

Once payouts are open, the bank card on Me › Referrals shows one button, **Add bank account**, or **Change account** once one was added. It calls `consumer-payout-account-start` with a return address on mesita.ai and opens Stripe's form in the in-app browser. When the form closes, however it closed, the app calls `consumer-payout-account-get` with `returned: true`, which reads the bank account from Stripe again, and then reads the standing again. Stripe needs an email: a guest whose account has none is asked for one on the card. The card is the one the [Refund ticket](../tickets/refund.md) shows (`bank-account-card.tsx`), and a changed bank account is told to the person.

## `consumer-partner-get`

It answers the signed-in guest only, in the Stripe mode commissions are earned in:

- `partner`: a `partners` row that has not left;
- `deactivated`: the referrer left the program;
- `partner_code`: the live code with `expires_at`; otherwise the newest one with `status` `expired` or `deactivated` and `ended_at`; null when there never was one;
- `payouts_open`: above;
- `bank_added`: the person added a bank account Stripe could pay at least once;
- `bank_ready`: Stripe can pay it now;
- `totals`: one entry per currency, every amount in minor units and summed on the server;
- `earns`: what a code earns at today's prices, one line for adding a place and one for a Premier year (`bought`, `pays_cents` after the 20%, `earns_cents`, `currency`), worked out from `platform_prices` by `earnsToday` (MESITA-7142).

| In `totals` | What it adds up |
| --- | --- |
| `clearing_cents` | commissions whose purchase is not final or whose money is not available yet |
| `on_hold_cents` | commissions whose charge is disputed, not sent yet |
| `needs_bank_cents` | payable, and Stripe has no bank account it can pay |
| `ready_cents` | payable |
| `problem_cents` | in a payout only staff can fix |
| `on_its_way_cents` | payouts Stripe is sending |
| `paid_cents` | payouts that reached the bank |
| `owed_back_cents` | paid for a purchase refunded or disputed later; it comes off the next payout |
| `next_payout_cents`, `below_minimum` | what the next payout would send, and whether that is under the minimum |

The first five add up what the person keeps of each commission; On its way and Paid add up what the payouts sent. The words and the sums are `commission-ledger.ts`'s, and Admin reads the same ones.
