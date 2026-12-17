# The commission

Every purchase paid with a code owes its referrer 50% of what Stripe actually charged. Mesita records that commission as a row and pays it to the referrer's own bank account, in a **payout** that staff send ([Paying people in their bank](../disputes-and-refunds/paying-people.md)). The referrer needs no Stripe account, and nothing sends money by itself: the cron only keeps each commission's facts up to date. A refund or a dispute takes a commission back ([Taking a commission back](taking-a-commission-back.md)).

**Bank payouts are closed today.** The flag `global_payouts` is off until Stripe approves Mesita, so no commission can be paid yet. A referrer still earns: every commission is recorded, kept for them, and paid once bank payouts open. There is no promised date.

## The row

`partner_commissions` is the program's accounting record: one row per coded purchase, unique on `purchase_kind` (`place_create` or `premier`) and `purchase_id`. The row stores **facts only**:

| Column | The fact |
| --- | --- |
| `amount_paid_cents`, `commission_cents`, `currency`, `livemode` | what Stripe charged after the discount, the 50%, the currency it settled in and the Stripe mode. `commission_cents` never changes |
| `taken_back_cents` | how much a refund or a lost dispute took back. It only goes up |
| `final_at` | when the purchase became final. Null: not yet |
| `available_on` | when Stripe makes the buyer's money available to Mesita: the charge's balance transaction's own date, never a guess |
| `disputed_at` | when the dispute now open on the charge began. Null: none open |
| `payout_id` | the last payout that included it |

`_shared/partners/commission.ts` is the one writer of the table; `payout_id` alone is written by the SQL function that opens the payout. Beside it, `commission-rules.ts` holds the pure rules (the 50% count, when a purchase is final, what a refund or a dispute takes back), `commission-stripe.ts` reads the charge and its disputes, `commission-sweep.ts` is the cron's pass, `commission-ledger.ts` reads what a person is owed, and `commission-payout.ts` is the press of Pay. No file in `_shared/partners/` writes to Stripe; a test scans for it.

The row has no status column and no transfer columns: those were the Stripe Connect transfers, dropped on 2026-12-17 (MESITA-7156). Where a commission stands is worked out from its facts.

## Where a commission stands

Where a commission stands is never stored. It is worked out from the facts each time it is asked, by the SQL function `partner_commission_standing`, and `commission-ledger.ts` adds the person's bank account and the payout's state:

| State | When |
| --- | --- |
| Clearing | the purchase is not final, or Stripe has not made the buyer's money available yet |
| Needs bank account | it can be paid, and Stripe has no bank account it can pay for the person |
| Ready to pay | it can be paid |
| On its way | it is in a payout Stripe is sending |
| Paid | its payout reached the bank |
| On hold | the buyer disputes the charge, and it was not sent yet |
| Problem | its payout failed for a reason only staff can fix |
| Void | nothing of it is left |

While bank payouts are closed, the phone shows Needs bank account and Ready to pay as one line, **Kept for you**, and offers no bank form ([Me › Referrals](me-referrals.md)).

A payout that failed, was returned by the bank or was canceled pays nothing, so its commissions are payable again with no write.

## Recording

A coded purchase gets its row once, and the amount always comes from Stripe, never from a client.

- **Not for your own code.** When the account that paid (`consumer_id` on `premier_refill_purchases` or `place_creation_payments`) is the code's referrer (`partners.consumer_id`), no row is written and Stripe is not read: the payer kept the 20% off and earns nothing ([The deal](deal.md), MESITA-6987). The sweep finds such a purchase again in `partner_commissions_missing` and skips it the same way.

- **Read from the balance transaction.** `amount_paid_cents` is what the charge put in Mesita's balance, in the currency it settled in: Mesita's account may settle a USD charge in MXN. `available_on` comes from the same balance transaction.
- **Fifty percent of the charge.** `commission_cents` is `PARTNER_COMMISSION_PERCENT` (50) of that amount, rounded half up. Stripe's fee comes out of Mesita's half. An add charged 1600 earns 800; a first Premier charged 16000 earns 8000.
- **Subscription adds.** A Pro or Max add sold as a subscription is read through its first invoice's PaymentIntent, stored on the row once paid. So the commission is 50% of what the add charged after the coupon, and a renewal never pays one.

## When a purchase is final

- **A Premier pack** is final once its days are granted.
- **A place-creation payment** is final once the place is created and the plan bought with it is granted, refunded, or there was none. While a plan is still starting or being refunded, the commission waits: that part may yet go back to the payer.
- **Refunded, refused or never paid:** the commission goes back whole and reads Void. A purchase row that is gone does the same.

## Reading Stripe

`syncCommission` reads the charge and its disputes and writes what they say now: how much was refunded, when the money is available, whether a dispute is open. It stores Stripe's present state, so the same event twice, or two events out of order, end the same. The charge is read again:

- on every **settle path** (Premier's grant; the place create's paid, created and refund steps), which never throws: the cron tries again;
- on Stripe's **refund and dispute events**, which throw on failure so Stripe delivers the event again;
- by the **cron**, for rows that can still change by themselves;
- at every **press of Pay**, for the commissions about to be paid.

## The cron

`cron-partner-transfers-sync`, run by the pg_cron job `sync-partner-transfers` every 5 minutes. The name is from when commissions were Stripe transfers. It sends no money. Each pass, in this Stripe mode only:

1. reads again every commission whose purchase is not final, whose available date is not read, or whose charge is disputed (`partner_commissions_to_step`, filtered in SQL before its limit, the row looked at longest ago first; a disputed one at most once an hour);
2. records any coded purchase from the last 30 days that a settle path missed (`partner_commissions_missing`, an anti-join in SQL).

- **Its budget.** A pass starts no new row after 40 seconds (`SWEEP_BUDGET_MS`, under pg_net's 50-second request timeout), answers `stopped: time_budget`, and the next pass continues.
- **Kill switches.** `select cron.unschedule('sync-partner-transfers');`, or switch `genesis_partners` off. With the flag off the cron records nothing (`skipped: flag_off`) but still keeps the facts of rows that exist: what was earned stays owed, and a refund is a refund.

## The payout

All of one person's payable commissions in one currency and one Stripe mode go in **one payout**. `payCommissions` in `commission-payout.ts` is the one function `admin-payouts-pay` calls for `page: referrals` ([Payouts](../admins/payouts.md)); the console has no page that sends it today.

- **The amount is counted from the rows, never taken from a screen.** The commissions are read again at Stripe, then the SQL function `referral_ledger` says which commissions the payout pays and how much it sends, and `referral_payout_open` counts once more while it holds the rows. When the caller counted something else it answers `changed`, and the press counts again, up to three times. An amount that is not the one staff confirmed (`expected_cents`) sends nothing: `changed`, with the new amount.
- **What is owed back comes off first** ([Taking a commission back](taking-a-commission-back.md)). When it takes everything, the press answers `nothing_ready`.
- **One press, one payout.** The person's `payees` row is the lock. The same press again answers the same payout; a press for commissions a payout already holds answers that payout. `referral_payout_open` links the commissions to the payout in the same transaction that opens it.
- **Returned or failed.** A payout the bank sent back, or one Stripe refused, is canceled first, and its commissions go in the next payout.
- **Refusals**, besides the payouts module's own (`not_available` with the flag off, `needs_bank`, `not_set_up`, `not_enough_money`): `nothing_ready`, `below_minimum`, `changed`, and `stripe` when a charge could not be read again.
- **Test and live never mix.** A commission, its payout and the bank account are all of one Stripe mode.

## The numbers Pato sets

Both are columns of `payout_config`, one row per Stripe mode, and both are **empty**: Pato has not set them.

- `referral_min_usd_cents`: the least a payout of commissions earned in dollars may send. Empty: no minimum.
- `referral_wait_days`: extra days a commission waits for disputes after the buyer's money is available. Empty: no extra wait.

## Dollars and pesos

A commission is owed in the currency its charge settled in, and a payout is one currency. Mesita's financial account holds dollars and the person is always paid pesos in their Mexican bank, so Stripe converts when it sends: a commission owed in dollars arrives as the pesos those dollars buy at Stripe's rate, and one owed in pesos arrives exact.

**Not proven.** The path has run only on fakes built from Stripe's documentation. What rate and fee Stripe applies to a dollar commission, and who bears them, is unknown until one test-mode payout runs end to end, which must happen before `global_payouts` goes on.

## A referrer who left, a code that ended

The code belongs to the person. Having no bank account, or changing it, never stops a code earning and never loses a commission. A code that ended stops earning; what it earned stays owed. A referrer who left keeps every commission already earned and is paid like anyone else.
