# System and Activity

Database is the last row of Objects; Activity is where operators watch what happened (Tickets) and what sold (Sales); Issues, off the rail, is what needs a person; Analysis is what things cost and whether the vendors answer (Cost and Ping). Settings are changed on Settings; outcomes are watched here (Pato, 2026-12-18, MESITA-7364). Limits in [Limits](limits.md) and Reservations in [Places](places.md); this page covers the rest.

## Database

**Database** (`/manage-database`, the rail's Objects › Database) resets the whole environment. It is destructive and has no undo. It is the page's one card. The two one-off jobs have no button since MESITA-7374 (Pato, 2026-12-18: jobs and what is not built are Linear todos, not console cards): `admin-pm-domains-register` (registers mesita.ai for Apple Pay and Google Pay on every place account that can charge; run again when payments go live) and `admin-visiting-hours-build` (builds Visiting hours for places that have none) are still deployed and run from a terminal.

**What a reset does.** `admin-database-reset` empties every operational table in `public`, deletes every auth user who is not a super admin, and deletes every stored file. What survives is data: the rows of `public.admin_reset_preserve`, read at run time by the SQL function `admin_reset_database`. They include the super admins and their accounts, the `app_config` settings row, the place vocabularies, the price and credit-term tables (`platform_prices`, `platform_stripe_prices`, `cashback_defaults` and their kin), `app_limits`, the stored exchange rates and the reset history. To keep a new table through a reset, add a row there; never edit the function. The page shows what is deleted and what is kept side by side.

**Guards.** A reset runs only when:

1. the caller passes the super-admin check;
2. the request carries the typed phrase `RESET` (the button is armed only once you type it, then a dialog asks once more);
3. `super_admins` is not empty (an empty list would delete every account, including the operator's);
4. no live money is open and no live Stripe object exists. Test-mode money does not block. A signed credit line (only the reset may delete one) and a checkout that never took money and has no Stripe id do not count, nor does any preserved table. A blocked reset answers 409 with what blocks it.

**Files in slices.** The database wipe is one statement; deleting files goes through the Storage API in slices, to a time budget. When a slice ends with files left, the card offers **Finish clearing files** instead of another reset (`{ confirm: "RESET", storageOnly: true }`). A files-only purge runs only after a finished wipe: it is refused while live money, a live Stripe row, or any row in a table that owns files or money remains. On load the page asks `admin-database-reset` with `{ status: true }` (read-only, no phrase) whether files are left, so a reload after a stalled purge still offers Finish clearing files. Every wipe and purge is logged with its actor in `admin_reset_history`. A wipe also lists the test-mode Stripe ids it left behind.

Deleting one guest or one place is not built; the disabled cards left with MESITA-7374.

## Tickets

**Tickets** (`/tickets`, Activity) is what happened at every place, newest first (Pato, 2026-12-18, MESITA-7412: "a centralized console of all the business activity but of all the places"). Seven tabs, each a link that reads only its own list: **Clicks** (the default), **Likes**, **Visits**, **Reservations**, **Vouchers**, **Gifts**, **Payouts** (`?tab=<name>`). One place's own lists are Business › Activity.

Six of them share one table and one read, `admin-tickets-list` (`{ list, before? }`, super-admins only, read-only; `_shared/admin/tickets-list.ts`). Each place opens in Mesita Business. There is no search and no filter (Pato, 2026-12-18, MESITA-7448); **Load older** brings the next page.

| List | What a row is | Read from |
|---|---|---|
| Clicks, Likes | a place opened or liked; a signed-out visitor reads Anonymous and a six-character code | `place_events`, kinds `viewed` and `saved` |
| Visits | a bill paid through Mesita, or one that ended unpaid; a bill still being paid is not listed | `pay_bills` |
| Vouchers | a purchase that was paid; Open shows its ticket on Sales | `wallet_purchases` |
| Gifts | credit one guest sent another; To is empty while nobody took it | `wallet_gifts` |
| Payouts | money Stripe sent to a place's bank, read live from every connected account, old ones included, ten at a time | Stripe |

Statuses are the [ticket catalog's](../tickets/the-catalog.md); a payout's is Stripe's own word. Money lists show the mode payments run in (`PAYMENTS_STRIPE_MODE`). When Stripe does not answer for one account, the Payouts tab says payouts are missing.

**Reservations** is [its own read](places.md#reservations), drawn as the same table, with the call log behind Open. It holds only reservations made through Mesita: a table booked by phone or in another system is not visible to us.

## Issues

**Issues** (`/issues`) is what only a person can put right. It left the menu (Pato, 2026-12-18, MESITA-7448) and stays at its address. These cards sat on Tickets and Logs until MESITA-7412. It holds, in order:

- **Voucher disputes**, an alert that shows only when there is one.
- **Money issues** (`MoneyIssuesCard.tsx`, `/issues#money-issues`; `/money-issues` redirects here): the nightly money check (checks that failed to run, open findings, findings cleared in the last 7 days), then credit purchases, then bill payments that need a hand. Each row offers **Retry settle** and **Mark resolved**, through `admin-money-issues-list`, `admin-settle-retry` and `admin-money-issue-resolve`. A "Test mode" chip shows when Stripe runs in test mode. See [Disputes and refunds](../disputes-and-refunds/README.md).
- **Reservations that need attention**: tickets that failed in a way that will not fix itself (a notice never delivered, a booking run that died), read from the reservations section of `admin-config-get`. Each row wears the ticket catalog's status chip. A failed read is shown, not hidden.
- **Google IDs to look at**: places guests see whose Google Place ID Google changed and Mesita could not settle by itself, newest first, at most 100 (`admin-place-google-ids-list`). Each opens on the place's Admin tab, whose [Google ID card](../business-app/admin.md#google-id) sets the right one. Nothing to look at, no card; a failed read is shown.

Refunds are their own page, [Revisions › Refunds](payouts.md).

## Sales

**Sales** (`/sales`) is Stripe's own list of entries as one plain table, newest first (Pato, 2026-12-18, MESITA-7452: "kinda like an excel of my stripe entries"): date, type, description, account, amount, fee, net, currency, status, and **Open**, which opens the entry in Stripe. **Open Stripe** opens the connected accounts there. No totals, no filters, no export: Stripe has them.

`admin-stripe-entries-list` (`_shared/admin/stripe-entries.ts`) reads `balance_transactions` live, 50 a page, on Mesita's own account and on every account a place has or had, and merges them. Nothing is stored. Account says whose money a row is. When Premier and payments run in different modes, Mesita's account is read in both, and every test row wears **Test**. An account that does not answer in 8 seconds is named, the rest still show, and **Show more** asks it again without skipping anything; one Stripe refuses is named and dropped.

## Trends

**Trends** (`/trends`, Analysis) holds the weekly numbers that were on Sales until MESITA-7452: **Voucher sales** by week with the newest purchases (`admin-voucher-sales-get`), the **Pay Bill** offer stats (`admin-bill-offer-stats-get`), **Places added per week** and the **Add and upgrade funnels** (`admin-pricing-funnel`) with the Stripe webhook events that failed in the last 30 days.

## Logs

**Logs** (`/logs`) is the raw feed. It left the menu for the moment (MESITA-7412) and stays at its address. It refreshes every minute while visible, and has a Refresh button.

- **Recent activity** is a merged feed of recent events from `admin-activity-summary-get` (it answers `{ windowDays, recentFeed }`). It includes operator actions recorded in `admin_operator_events`, such as limit changes.
- **Enrichment workflow**, collapsed, lists raw Render lines from the last day through `admin-logs-list`, with a search, for deep debugging.

## Ping

**Ping** (`/billing-test`) checks every paid vendor: Firecrawl, Apify, Twilio, ElevenLabs (and its post-call webhook), OpenAI, Perplexity, Google Places, Render, Stripe, Foursquare, email (Resend) and Expo push (the last four since MESITA-7329). Each card says whether the key is set, whether the vendor still accepts it, and how much balance is left. One button runs every check through `admin-api-health-check`, since the keys live only in Edge Function secrets. Use it when a pipeline run degrades and you need to know which vendor went dark. The Stripe card reads the balance with the key payments run on and turns Degraded when that key's mode is not the mode payments are set to. The email card covers the two emails Mesita sends (a team invite and the owner's credit-line decision), reads Not set up while `EMAIL_API_KEY` is unset (production on 2026-12-17: both are skipped), accepts a sending-only key and turns Degraded when `EMAIL_FROM` is unset, since nothing is sent then. Expo push takes no key from Mesita, so its card only says whether the push service answers; none of the four sends or charges anything.

Below the cards, the **Apify** box loads on open through `admin-apify-usage-get`. It reads Apify's own run list, so it counts runs from Supabase and Render alike: this billing cycle's spend against the monthly limit, spend per day, then one card per scraper Mesita runs (Google Maps for Google reviews, Instagram profile, Instagram posts for Instagram images, Facebook pages) with runs, success rate, succeeded, failed, timed out and aborted counts, spend, cost and time per run, last run and last problem, over 24 hours, 7, 30 or 90 days. Google images come from Google Places, not Apify, so they have no card.

## Cost

**Cost** (`/cost`) shows what one place costs Mesita in published vendor prices, in US dollars, after Google's free allowance. It calls no vendor, so opening it costs nothing. Since MESITA-7329 the rate card also carries Foursquare (Create: one Pro search and one Premium details call; Deep Update: the details call; the first 10,000 Pro calls a month are free) and the embedding of the Semantic Summary, and Deep Update's note says Visiting hours ride on its Google Maps run. Above the rates, **What builds really cost** sums the last 30 days of `place_enrichment_runs` (`_shared/admin/run-spend.ts`, served by `admin-config-get` when the body carries `runSpend: true`): runs, how many finished, the total, the average per finished build and a row per trigger. That money is Render's own estimate and leaves out Google and the final OpenAI write, so it reads lower than the published rates; the card is hidden when the runs cannot be read. Last comes **Call cost** (MESITA-7364; it sat on Settings › Reservations before): what ElevenLabs billed for the reservation agents' calls over the last 30 days, per minute and per call, in pesos first; see [Reservations: admin and testing](../reservations/admin-and-testing.md).

- **Fixed** is Create, once per new place. Create runs the whole pipeline: the door prompt's quick profile, then the full build, the same vendor calls as Rebuild.
- **Variable** grows with unique viewers (the same person opening the place again does not count): Fast Update, Deep Update and Rebuild (the whole build again, on places with no owner), each with its vendor calls.

When each variable job runs is Updation's live schedule, read through `admin-config-get`. A closing note counts each job's runs, and its cost, over a place's first 300 unique viewers on that schedule (`first300Viewers` in `cost/prices.ts`). If the schedule cannot be read, the page says so and uses the defaults.

There is one rate card: `cost/prices.ts` exports the per-call rates. The Cost page and Updation's per-place estimate (`enricher-config/cost-model.ts`) are both built from it, so the two pages agree.
