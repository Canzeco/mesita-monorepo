# System and Activity

Database is its own group of one row, Reset; Activity is where operators watch what happened (Logs, Tickets and Reservations); Analysis is what things cost and whether the vendors answer (Cost and Ping). Settings are changed on Settings; outcomes are watched here (Pato, 2026-12-18, MESITA-7364). Notifications is in [Money and Notifications](money-and-notifications.md), Limits in [Limits](limits.md) and Reservations in [Places](places.md); this page covers the rest.

## Database

**Database** (`/manage-database`, the rail's Database › Reset) resets the whole environment. It is destructive and has no undo. Under the reset sit two **Jobs** (MESITA-7329) that needed a terminal before, each one press and safe to press again: **Apple Pay and Google Pay domains** registers mesita.ai on every place account that can charge, in the payments mode now set (`admin-pm-domains-register`; the page keeps calling until every account is done, and it is run again when payments go live), and **Visiting hours** builds them for 20 ready places that have none (`admin-visiting-hours-build`; one Google Maps run on Apify each, about US$0.006, else a model estimate) and says how many places still have none.

**What a reset does.** `admin-database-reset` empties every operational table in `public`, deletes every auth user who is not a super admin, and deletes every stored file. What survives is data: the rows of `public.admin_reset_preserve`, read at run time by the SQL function `admin_reset_database`. They include the super admins and their accounts, the `app_config` settings row, the place vocabularies, the price and credit-term tables (`platform_prices`, `platform_stripe_prices`, `cashback_defaults` and their kin), `app_limits`, the stored exchange rates and the reset history. To keep a new table through a reset, add a row there; never edit the function. The page shows what is deleted and what is kept side by side.

**Guards.** A reset runs only when:

1. the caller passes the super-admin check;
2. the request carries the typed phrase `RESET` (the button is armed only once you type it, then a dialog asks once more);
3. `super_admins` is not empty (an empty list would delete every account, including the operator's);
4. no live money is open and no live Stripe object exists. Test-mode money does not block. A signed credit line (only the reset may delete one) and a checkout that never took money and has no Stripe id do not count, nor does any preserved table. A blocked reset answers 409 with what blocks it.

**Files in slices.** The database wipe is one statement; deleting files goes through the Storage API in slices, to a time budget. When a slice ends with files left, the card offers **Finish clearing files** instead of another reset (`{ confirm: "RESET", storageOnly: true }`). A files-only purge runs only after a finished wipe: it is refused while live money, a live Stripe row, or any row in a table that owns files or money remains. On load the page asks `admin-database-reset` with `{ status: true }` (read-only, no phrase) whether files are left, so a reload after a stalled purge still offers Finish clearing files. Every wipe and purge is logged with its actor in `admin_reset_history`. A wipe also lists the test-mode Stripe ids it left behind.

Delete consumer and Delete place appear under "Coming later", disabled.

## Logs

**Logs** (`/logs`) is what happened: reservations that need a person, Google IDs to look at, then the feed.

## Tickets

**Tickets** (`/tickets`) is the money that moved, in two tabs, each reading only its own data: **Sales** (`/tickets`) and **Refunds** (`/tickets?tab=refunds`). They were tabs of Logs for a day (MESITA-7316); the old `/logs?tab=` addresses forward.

**Sales** is Mesita's view of the money: an open voucher dispute first as an alert, **Voucher sales** by week with the newest purchases and their ticket (`admin-voucher-sales-get`, `?ticket=<id>`), the **Pay Bill** offer stats (`admin-bill-offer-stats-get`), **Money issues**, **Places added per week** and the **Add and upgrade funnels** (`admin-pricing-funnel`) with the Stripe webhook events that failed in the last 30 days. These cards sat on Payments until MESITA-7316.

**Money issues** (`MoneyIssuesCard.tsx`, `/tickets#money-issues`; `/money-issues` redirects here) lists, in order: the nightly money check (checks that failed to run, open findings, findings cleared in the last 7 days), then credit purchases, then bill payments that need a hand. Each row offers **Retry settle** and **Mark resolved**, through `admin-money-issues-list`, `admin-settle-retry` and `admin-money-issue-resolve`. A "Test mode" chip shows when Stripe runs in test mode. See [Disputes and refunds](../disputes-and-refunds/README.md).

**Refunds** pays the guests of a restaurant whose Commerce account ended; see [Payouts](payouts.md).

**Activity** refreshes every minute while visible, and has a Refresh button.

- **Reservations that need attention** comes first: tickets that failed in a way that will not fix itself (a notice never delivered, a booking run that died), read from the reservations section of `admin-config-get`. Each row wears the ticket catalog's status chip. A failed read is shown, not hidden.
- **Google IDs to look at**: places guests see whose Google Place ID Google changed and Mesita could not settle by itself, newest first, at most 100 (`admin-place-google-ids-list`). Each opens on the place's Admin tab, whose [Google ID card](../business-app/admin.md#google-id) sets the right one. Nothing to look at, no card; a failed read is shown.
- **Recent activity** is a merged feed of recent events from `admin-activity-summary-get` (it answers `{ windowDays, recentFeed }`). It includes operator actions recorded in `admin_operator_events`, such as limit changes. Per-place view counts are on the place's Views page in Mesita Business, built from `place_open_events`.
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
