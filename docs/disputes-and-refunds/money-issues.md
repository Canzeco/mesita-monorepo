# Money issues and the nightly check

Money issues is the one Admin card where staff fix money that went wrong: purchases and bill payments under review, stuck or failed, and the problems the nightly check found. Every fix is a button there, never a database edit. The nightly check, `cron-wallet-reconcile`, looks for impossible states in the ledger and the Stripe event tables and records each one as a finding.

## The card

Admin › Configurations › Offers › Money issues (`/payments-config#money-issues`, `MoneyIssuesCard.tsx`; read by `admin-money-issues-list`). It lists purchases and payments under review, stuck, or failed with a PaymentIntent, plus the findings of the nightly check and of fee reads. The page's admin side is also in [Admins](../admins/configurations.md).

**The findings.** Each finding carries the Stripe mode of its subject (`wallet_reconcile_findings.livemode`, filled on insert by the trigger function `internal.wallet_reconcile_findings_livemode` from the purchase or payment). The page lists the findings of its own mode and those with no mode (a guest's balance, a Stripe event), with no age limit, up to the 1,000 newest. A fee finding that happens again after an admin resolved it takes a new id through `wallet_note_finding()`, so it lists again; the old resolution and its note stay. A nightly finding keeps its id.

**The buttons.**

- **Retry settle** (`admin-settle-retry`) runs the settle path for one row. It shows only on rows the server will run it on (`retryDecision`: `opening` or `open`, or under review, never paid, with nothing uncovered).
- **Refund** (`admin-payment-refund`), only on a paid row ([Refunds](refunds.md)). A refused refund shows the server's sentence and what it sent: the credit already spent (`spent_cents`), Stripe's code (`stripe_code`) and the code. The refund dialog promises to take back credit and bonus only on a credit purchase; on a bill payment it names the refund alone.
- **Mark resolved** (`admin-money-issue-resolve`) needs a note. No money moves.

When the list cannot be read again after a fix, the card says it is out of date and the acted-on row's buttons stay disabled until a reload.

## The nightly check

pg_cron runs `cron-wallet-reconcile` once a day at 09:00 UTC. It calls `wallet_reconcile_run()`, which runs each check in isolation, writes one `wallet_reconcile_runs` row per check, and upserts what it finds into `wallet_reconcile_findings`. A check that errors reads "failed to run", never clean, and the function answers 500 so the cron log shows it too.

The checks:

| Check | What it finds |
| --- | --- |
| `negative_balance` | A guest's balance at a place below zero |
| `purchase_credit_sum` | A paid purchase whose ledger entries do not add up to price plus bonus |
| `duplicate_intent` | One PaymentIntent on two rows |
| `refund_over_charge` | Refunded more than was charged |
| `stripe_event_unfinished` | A Stripe event received but never finished |
| `credit_on_unpaid_purchase` | Credit on the ledger for a purchase that was never paid |
| `partner_debt_other_currency`, `partner_commission_held`, `partner_take_back_stuck` | Referral partner money that needs a person ([Referrals](../referrals/README.md)) |

## Failed cron calls

Every 5 minutes, `internal.cron_http_failures_scan` lists any cron job's failed call to its Edge Function (non-2xx, timeout, transport error) as a `cron_http_failed` finding. The finding names the job and the URL, because every cron job posts through `internal.cron_http_post(job := …)`, which records each request in `internal.cron_http_requests` (kept one day). A cron job never calls `net.http_post` directly; one that did would still list, unnamed.

One job is left out: `keep-console-warm`, which pings Edge Functions every 30 seconds only to keep them warm. Its calls time out now and then on a 5-second DNS stall; a missed ping costs one cold start and moves no money, so the scan skips it and the card shows only the failures of jobs that do money or data work (MESITA-6825). The 209 warm-ping rows listed before that were resolved with a `MESITA-6825:` note, not deleted, and the one unnamed 409 stays open.
