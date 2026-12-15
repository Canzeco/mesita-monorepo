# The commission

Every purchase paid with a code owes its referrer 50% of what Stripe actually charged. Mesita records that commission as a row, then pays it by one Stripe transfer from Mesita's own account to the referrer's connected account. The payment design is "separate charges and transfers": the place pays Mesita in full, Mesita transfers the commission linked to that charge, and Stripe pays it out to the referrer's bank on its normal schedule. A refund or dispute takes it back ([Taking a commission back](taking-a-commission-back.md)).

## The row

`partner_commissions` is the program's accounting record: one row per coded purchase, unique on `purchase_kind` (`place_create` or `premier`) and `purchase_id`. It holds the referrer and the code, `amount_paid_cents` (after the discount), `commission_cents` (never more than paid), the currency, the Stripe mode, the Stripe charge, the Stripe transfer (one per commission) and a status:

| Status | Meaning |
| --- | --- |
| `pending` | recorded, not sent yet |
| `transferred` | the transfer was made |
| `reversed` | a refund or dispute took the transfer back |
| `owed_back` | it could not be reversed, so it comes off the referrer's next commissions |
| `void` | nothing is due |

`_shared/partners/commission.ts` is the one writer of the table. Beside it, `commission-rules.ts` holds the pure rules (the 50% count, where a purchase stands, the take-back arithmetic), `commission-stripe.ts` reads the charge and asks for the transfer, and `commission-sweep.ts` is the cron's sweep, `syncPartnerCommissions`.

## Recording

A coded purchase gets its row once, and the amount always comes from Stripe, never from a client.

- **Read from the balance transaction.** `amount_paid_cents` is what the charge put in Mesita's balance, in the currency it settled in. A transfer drawn on a charge (`source_transaction`) must be in that currency, and Mesita's MX account may settle a USD charge in MXN.
- **Fifty percent of the charge.** `commission_cents` is `PARTNER_COMMISSION_PERCENT` (50) of that amount, rounded half up. The amount is the charge's gross less any refund, so Stripe's fee comes out of Mesita's half. Every line earns: an add's place line and its Premier line alike. An add charged 1600 earns 800; an add with Premier charged 16000 earns 8000.
- **Subscription adds.** A Pro or Max add sold as a subscription is read through its first invoice's PaymentIntent, stored on the row once paid. So the commission is 50% of what the add charged after the coupon, and a renewal never pays one.

## When the transfer is made

- **A Premier pack** is paid once its days are granted.
- **A place-creation payment** is paid once the place is created and the plan bought with it is final: granted, refunded, or no plan.
- **The charge is read again** before each transfer, so a part refunded first (a plan that could not start) is not paid. Example: a place of 1600 plus a plan of 14400, with the plan refunded, transfers 800.
- **Refunded before sending.** A purchase refunded before any transfer goes to `void`.
- **Restatement.** When the amounts change before sending, the new amounts and the take-back split (clamped under the new commission, `clampTakeBack`) are written in one write, so a take-back recorded meanwhile never blocks it. A restated row that carries a take-back reads `void` and is never sent.

## The transfer

One transfer per row, made on Mesita's account to the referrer's account. It sets `source_transaction` to the charge, `transfer_group` to `partner-commission-<row id>`, the idempotency key to `partner-commission-<row id>-<destination account>-<cents>`, and metadata naming the commission.

- Before making a transfer, the group is searched for one already made, so a retry never pays twice.
- Because the key names the destination and the amount, a referrer whose Stripe account changed, or a commission restated before its transfer, is paid on the next run instead of Stripe answering `idempotency_error` for a day.
- **One move at a time.** Every transfer or reversal on a row first takes a short lease (`working_until`), so the webhook, a settle path and the cron never post twice for one row.

## A referrer who cannot receive

When the referrer has no account in this Stripe mode, payouts are not ready yet, or the referrer left, the row stays `pending`. A referrer can earn before connecting Stripe; the money moves once the account is ready. A pending commission of a referrer who left stays theirs and is never voided by the system. The nightly money check lists it in Admin › Money issues (`partner_commission_held`) for Pato to decide.

## Who moves a commission

- **The settle paths**: Premier's grant, and the place create's paid, created and refund steps. A second place-creation start that finds its open row paid meanwhile steps the commission too.
- **The cron.** `cron-partner-transfers-sync`, run by the pg_cron job `sync-partner-transfers` every 5 minutes. Each pass does three things, in order:
  1. finishes any take-back left half done;
  2. records any coded purchase from the last 30 days that a settle path missed, newest first (`partner_commissions_missing`, an anti-join in SQL);
  3. steps every pending row: transfer, void or wait.
- **Its budget.** A pass starts no new row after 40 seconds (`SWEEP_BUDGET_MS`, under pg_net's 50-second request timeout), answers `stopped: time_budget`, and the next pass continues. The backlogs are filtered in SQL before their limit (`partner_commission_take_backs_open` uses a partial index), and pending rows are read page by page, up to ten pages a pass, so rows that need nothing never crowd out one that does.
- **Paying the ready first.** The pending read runs twice: first only the rows of referrers whose `payouts_ready` is true, then every row (so a refund still voids a waiting referrer's row). Any guest can make a code before connecting Stripe, so waiting rows can outnumber ten pages; this order keeps them from starving a referrer who can be paid. The first read reaches the referrer through the row's code: a commission's only foreign key is `(partner_id, code)` → `partner_codes`, and the code points at `partners`, so the read embeds `partner_codes!inner(partners!inner(payouts_ready))` and filters on `partner_codes.partners.payouts_ready`. A direct `partners` embed has no relationship, and PostgREST refuses the whole read, which would stall every pass (logged as `sweep_read_failed`, step `pending_ready`). The money tests' fake refuses an embed with no foreign key, and pgTAP pins both keys.
- **Kill switches.** `select cron.unschedule('sync-partner-transfers');`, or switch `genesis_partners` off. With the flag off, the cron records and sends nothing (it answers `skipped: flag_off`) but still finishes take-backs, because the webhook and settle paths still take commissions back: a transfer already made is money either way.
