# Scheduled jobs

Mesita's clock is `pg_cron` in the production database: 24 jobs, every one created by a migration. Eleven call an Edge Function through `internal.cron_http_post`, `keep-console-warm` pings several, and the rest run SQL in the database. Times are UTC. "Every 5 minutes" jobs start on different minutes on purpose, so they never all run at once. `cron.job` is the authority when it and this page disagree.

## Money

| Job | When | What it does |
| --- | --- | --- |
| `settle-wallet` | every 5 minutes | `cron-wallet-settle`: settles open voucher purchases and card payments against Stripe, the backstop of the webhook ([The ledger](../credits/the-ledger.md)). It also settles [Quick Checkout](../vouchers/quick-checkout.md) purchases, a late payment included, and sends the emails with their link that are due |
| `sweep-bills` | every minute | `cron-bills-sweep`: ends every bill past its time or whose side went silent ([Pay Bill](../pay-bill/pay-is-waiter-led.md)) |
| `expire-bids` | every minute | `wallet_bids_expire()`: ends bids past their time and settles an Accept left halfway ([Bids](../bids/overview.md)) |
| `push-bids` | every minute | `cron-bid-pushes`: the pushes a place's team is owed for a live bid ([Team pushes](../bids/team-pushes.md)) |
| `sync-premier` | every 5 minutes | `cron-premier-sync`: settles Premier purchases a guest never came back for, and retries Stripe customers of closed accounts ([Purchases](../premier/purchases.md)) |
| `recompute-premier` | every 5 minutes | `place_premiers_recompute_due()`: starts and ends Premier days on time ([Premier](../premier/overview.md)) |
| `sync-place-creates` | every 5 minutes | `cron-place-creates-sync`: finishes paid adds whose payer never came back ([Paid add](../creation/paid-add.md)) |
| `sync-partner-transfers` | every 5 minutes | `cron-partner-transfers-sync`: keeps what each referral commission is worth true to Stripe; it sends no money ([Commission](../referrals/commission.md)) |
| `partner-codes-roll` | 00:15 daily | `partner_codes_roll()`: renews referral codes ([Codes](../referrals/code.md)) |
| `reconcile-wallet` | 09:00 daily | `cron-wallet-reconcile`: the nightly check of the ledger against itself and Stripe's events ([Money issues](../disputes-and-refunds/money-issues.md)) |

## Places and guests

| Job | When | What it does |
| --- | --- | --- |
| `run-reservation-retries` | every minute | `cron-reservations-retry`: wakes every reservation step that is due, after it closes the dead ones ([Retries](../voice-agent/retry-protocol.md)) |
| `unstick-enriching-places` | minute 41 of every hour | `place_enrichment_unstick()`: frees a place whose build died ([The machine](../enrichment/machine.md)) |
| `close-stale-place-enrichment-runs` | every 5 minutes | `place_enrichment_runs_close_stale()`: closes the log row of a run that never ended |
| `check-google-ids` | 09:35 daily | `cron-google-ids-check`: asks Google whether old Place IDs still exist ([Fast Update](../updation/fast-update.md)) |
| `place-like-counts-recount` | 10:10 daily | `place_like_counts_recount()`: rebuilds every like count from its rows ([Where the data lives](../social/where-the-data-lives.md)) |
| `alarm-adds` | Mondays 15:05 | `cron-adds-alarm`: files a Linear issue for Pato when places added fall ([The alarm](../premier/at-add.md)) |
| `refresh-instagram-token` | Mondays 04:17 | `cron-instagram-token-refresh`: renews the Instagram token before its 60 days end ([Instagram](../consumers/instagram.md)) |

## Housekeeping

| Job | When | What it does |
| --- | --- | --- |
| `keep-console-warm` | every 30 seconds | pings the Edge Functions the console opens with, so they answer fast ([Serving](../functions/serving.md)) |
| `scan-cron-http-failures` | every 5 minutes | lists every failed call of the other jobs on Admin › Money issues ([Failed cron calls](../disputes-and-refunds/money-issues.md#failed-cron-calls)) |
| `prune-logs` | 04:40 daily | `internal.prune_logs()`, the windows below |
| `prune-cron-run-details` | 04:00 daily | pg_cron's own run history past 7 days |
| `prune-place-enrichment-runs` | 04:20 daily | ended enrichment runs past 400 days |
| `prune-stripe-connect-events` | 04:25 daily | processed `stripe_connect_events` past 30 days |
| `prune-stripe-platform-events` | 04:27 daily | processed `stripe_platform_events` past 30 days |

`internal.prune_logs()` deletes rows older than:

- **7 days:** `place_create_ip_hits`.
- **30 days:** `place_verification_sends`, `reservation_call_counters`.
- **180 days:** `place_open_events`, `place_enrichment_events`, `consumer_analytics_events`, `wallet_reconcile_runs`.
- **365 days:** `admin_operator_events`.

## Stopping one

`select cron.unschedule('<job>');` stops a job at once. A migration must follow in the same session, or the repo and production disagree (I-5). Stopping `settle-wallet`, `sweep-bills` or `expire-bids` leaves guests' money or bills waiting until someone turns it back on.
