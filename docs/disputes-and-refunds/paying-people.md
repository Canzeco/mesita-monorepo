# Paying people in their bank

Mesita can send money from its own Stripe balance to a person's Mexican bank account, through **Stripe Global Payouts**. It is one system for two kinds of money: a **Refund** Mesita owes a guest, and a **referral commission**. The person needs no Stripe account: they type their bank account once, on Stripe's own form, and both kinds use it.

**It is built and off.** The feature flag `global_payouts` is off and no payout has ever been sent, in test or live mode. Referral commissions are paid this way and no other ([The commission](../referrals/commission.md)): while the flag is off they are recorded and kept, and Me › Referrals offers no bank form. A guest's [Refund](../tickets/refund.md) is paid this way too; while the flag is off its ticket says Mesita keeps the money.

## What turns it on

All of this is Pato's, in this order:

1. Stripe approves Mesita for Global Payouts.
2. In Stripe, two financial accounts: one for Refunds money, one for Mesita's own money, which pays commissions. Their ids (`fa_...`) go in `payout_config`, in the row of that Stripe mode, by a migration. They are not secrets. The two can never be the same account.
3. A restricted live key with only the payouts permissions: recipient configuration, payout methods, outbound payments and payout intents (write), and financial accounts (read). It is the secret `STRIPE_PAYOUTS_KEY_LIVE`.
4. In Stripe, an event destination on Mesita's own account that sends thin events to `webhook-stripe-payout-event`: every `v2.money_management.payout_intent.*` and `v2.money_management.payout_method.*` event, and the recipient events of `v2.core.account`. Its signing secret is `STRIPE_PAYOUTS_WEBHOOK_SECRET`.
5. A migration turns the flag on.

In test mode the key is the test key Mesita already has; live follows `PAYMENTS_STRIPE_MODE`, the switch of the rest of the money.

## The person

One `payees` row per guest and Stripe mode. It keeps Stripe's id for the person, Stripe's id for the bank account in use, whether Stripe can pay them (`ready`), and when the bank account last changed. **Mesita never sees or stores a CLABE or any other bank detail.**

- **Adding a bank account.** `consumer-payout-account-start` answers a fresh link to Stripe's form. The link opens once and dies in about five minutes, so every tap asks for a new one. The guest comes back through the same web page as the other Stripe forms, with `?stripe=return`, or `?stripe=refresh` when the link was dead. Stripe needs an email: a guest whose account has none is asked for one (`email_needed`).
- **Reading it.** `consumer-payout-account-get` answers `needs_bank` or `ready`, for the signed-in guest only.
- **Ready is Stripe's word.** It is read from Stripe again when the guest comes back, on every event, and before every payout.
- **Changing it.** The same form changes the bank account; there is no way to remove it. When a different account replaces one that was there, Mesita stores the time. `payout_config.bank_change_wait_days` can make Mesita wait that many days before paying a changed account. It is empty, so there is no wait: Pato has not set a number. Every change is told to the person, by a Me › Notifications row and a push, so someone who did not make it can write to Mesita.
- **Deleting the Mesita account.** A guest with a `payees` row counts as having history: the account is closed, not erased ([Closing an account](../consumers/closing-an-account.md)), because money may still be owed or on its way.

## A payout

One `payouts` row per payout, opened by a staff press of Pay and never by itself. It names what it pays (one Refund, or every payable commission of that person in one currency) and who pressed.

| What a screen says | When |
| --- | --- |
| Needs bank account | none added, Stripe cannot pay it, or the bank refused it |
| Ready | Mesita can press Pay |
| On its way | Stripe has it |
| Paid | Stripe posted it |
| Problem | Mesita has to act; the reason is Stripe's code |

- **Once.** Two taps, two admins at once, or a press after a lost answer send one payout. `payout_open`, in the database, locks the person and refuses a second payout for something already being paid; Stripe gets the payout's own id as the idempotency key.
- **A lost answer** shows as Problem, `not_confirmed`. Pressing Pay again finds out, and never sends twice. Stripe remembers the key for 30 days; after 29, Mesita stops asking and the Problem reads `check_stripe` and a person looks in Stripe.
- **Returned.** A bank can send back a payout that was already Paid. It stops being Paid at once, and becomes Needs bank account or Problem.
- **Failed, then paid again.** The failed payout is canceled at Stripe first, and only then a new one opens.
- **Enough money.** A press is refused when the financial account is short (`not_enough_money`). Stripe also refuses to overdraw it.
- **Pesos and dollars.** A Stripe financial account holds dollars, not pesos. The person is always paid pesos. A Refund owed in pesos keeps its exact amount and Stripe converts from dollars, at Stripe's rate and fee, which Mesita pays. A commission owed in dollars is sent as dollars and arrives as the pesos they buy.
- **Test and live** never meet: a row, its person and Stripe's object must all be of one mode.

## What Stripe tells Mesita

`webhook-stripe-payout-event` hears Stripe's events. Each one is only a reason to look: Mesita reads the payout or the person again and stores what Stripe says now, so a repeated, late or out-of-order event changes nothing. Its replay guard is `stripe_platform_events`, the table of Mesita's other Stripe receiver, so the nightly money check also reports a payout event that never finished ([Money issues](money-issues.md)).

Turning the flag off stops new payouts, not those already with Stripe. Their events answer 404 while it is off, and Stripe repeats them for three days. After that, a payout sent before the flag went off keeps its old state until `syncPayout` reads it again.

## The code

`supabase/supabase/functions/_shared/payouts/`: `payee.ts` (the person), `payout.ts` (Pay, cancel, the plain state) and `events.ts` (Stripe's events). Every answer code is listed beside the function that gives it. Staff press Pay in Admin › [Payouts](../admins/payouts.md). Its door checks for a super admin and takes the amount from its own rows, never from the screen: what the admin confirmed only has to match it, and `changed` carries the amount as it is now. For commissions that counting is `payCommissions` (`_shared/partners/commission-payout.ts`), which opens the payout through its own SQL function, `referral_payout_open`, so the commissions are linked to the payout in the same transaction. For a Refund it is `payRefund` (`_shared/refunds/pay-refund.ts`), through `refund_payout_open`, which also refuses while the place's account is not settled.

Not proven against Stripe, because Mesita is not approved yet: the whole path has run only on fakes built from Stripe's documentation. Before the flag goes on, one test-mode payout has to run end to end.
