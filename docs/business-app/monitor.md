# Activity

Activity is one page of read-only sub-pages that show a place's records: who its guests are, who looked at it, what they paid, what they bought and gave, and what reached the bank. Every sub-page is a header with Export, one row of four numbers (Reservations, Rewards, Funding and Card payments none), each with one line saying what it means, and one table. Views, Reservations, Rewards and Bills are open to the whole team; Customers, Prepayments and Gifts to the owner, editors and Mesita staff (a viewer is told so, `viewer_only`); Payments and credits only to the owner and staff (an editor is told they are the owner's, `owner_only`). Records from before the claim show too. What each record means belongs to its own system: [Rewards](../rewards/README.md), [Pay bill](../pay-bill/README.md) (bills), [Vouchers](../vouchers/README.md), [Gifts](../gifts/README.md), [Bids](../bids/README.md), [Social](../social/README.md) (opens and likes), [Tickets](../tickets/README.md) (statuses and colours).

## The pages

The menu has one **Activity** row (Pato, 2026-12-16, MESITA-7147). It opens one page, **Activity**, whose sub-pages are the one bar inside the header ([The page header](page-header.md)): **Customers · Views · Reservations · Prepayments · Injections · Bills · Gifts · Payouts** (MESITA-8087; addresses and keys keep their old names), Injections only while `special_vouchers` is on. Bids are inside Prepayments and the card's stamps inside Bills, each with no chip; their old addresses redirect. The Activity row opens on Customers, or on Prepayments while a bid is live, whose count the row wears. No sub-page wears a padlock (MESITA-7634). The phone's bar has the same order.

- **Addresses.** Each sub-page is its own address, `/places/<id>/activity/<sub-page>` (`customers`, `views`, `likes`, `bookings` for Reservations, `rewards`, `bills`, `vouchers`, `past-bids`, `advances`, `gifts`, `payouts`, and `money` for Card payments). `/places/<id>/activity` typed by hand opens Customers. The old addresses, one level up, and `visits`, redirect with the query kept (`next.config.ts`). Links are built by `placeTabHref` (`lib/routes.ts`); the bar's list is `components/shell/place-sub-pages.ts`, drawn by `SubPageBar.tsx`.
- **Card payments** has no tab; links from Customers and Bills reach it, and the row names it last while open.
- **Before payments are turned on** (Pato, 2026-12-17, MESITA-7228): every tab shows. Customers, Views, Reservations and Rewards work; the money pages carry no mark in the row and open one **Activate Payments first** panel, centred in a full-width card, with a button to Payments ([Overview](overview.md#the-console-grows-with-the-place)).
- **The phone** is the same: one Activity row, the same bar inside the header, and the period first among its buttons ([The business side](../mobile-app/business-side.md)).

- **Customers**: a guest is the place's customer when they have any money row here (bill, payment, voucher or credit, gifted credit included) or liked the place, even before a visit. Quiet likes and closed accounts don't count, and signed-out visitors never do.
- **Views**: Views, Opens and Likes on one page, each with its own chart and colour, then the Opens or Likes table ([Views](views.md)).
  - **Likes**: who liked the place, same log, same naming rule. An unlike removes them. `/activity/likes` redirects here.
- **Reservations** (Pato, 2026-12-18, MESITA-7413): the tables guests asked for here **through Mesita**, newest ask first. A line says bookings from elsewhere are not visible. Columns: the table's name · Table for (the booked time) · People · Asked · Reference · Status; the note is in the modal. No test tickets, no member id, phone or email. Read-only; the switch is on General, whose section holds the key `reservations`.
- **Bills** (MESITA-8036, MESITA-8065; address `/activity/bills`, kind `visits`): one row a visit. Where Rewards is on, the row says what the visit did on the guest's [card](../rewards/business-page.md#what-happened-in-activity) (**Stamps**: "4 of 7 · Story · Reward given"), and a stamp with no paid bill is a row of its own, status No bill. Bills are linked to the payments that paid them; one SQL rule (`place_visit_rows`) decides which count. Columns: When · Credits used · Outside Mesita · Tip · Total · Stamps · ID · Status. Outside Mesita is cash or the place's own terminal; Mesita never knows which (MESITA-7272). A line over the list tells the place what to do when credits cover the whole bill: enter them as a discount on its terminal and leave MX$1 to charge outside Mesita (MESITA-8096).
- **Prepayments** (address `/activity/vouchers`): each voucher a guest bought, linked to the credit it added. While [Special](payments.md#special) is on, each row names its kind, Standard, Special or Bid (the server's `voucher_kind`), and a Special row's ticket reads **Your share**, **Mesita's share** (`place_share_cents`, `mesita_share_cents`) and "Mesita Capital credit sold".
- **Gifts**: every gift link at the place: From, To ("Not taken yet" while open), the amount and its status (Received, Waiting, Taken back).
- **Injections** (key and address `advances`; owner and staff): what Mesita [paid the place ahead](../vouchers/special.md#what-the-place-sees). No Export or period.
- **Payouts**: payouts to the bank, read live from Stripe on the place's account and the owner's earlier ones; when one does not answer, a line says so. Columns: Bank ••last4 · Started (the place's time) · Arrives (Stripe's date, UTC) · Amount · Status, with the failure message in the row's modal. **Open Stripe** joins the header when an account is connected.
- **Card payments**: Stripe card charges only (When · Amount · Status · Bill); cash and credit live on Bills. A payment's amount is the card part plus the tip.

## Which account a row belongs to

Nothing leaves Activity when a Merchant account ends or the Stripe account changes: each bill, voucher, gift, card payment, bid and payout names its own ([how](../credit-lines/commerce-accounts.md#every-row-of-activity-says-its-account)). The row modal ends with **Merchant account** (its number) and **Stripe account** (`acct_…`), and the Export has both columns. The list says nothing while the place has had one Merchant account; from the second, it gains a Merchant account column (`lib/row-account.ts`). Customers, Views, Reservations and Rewards name none.

## The four numbers

One row (`AnalyticsCard`), four unless the table says fewer: label over number over one line that says what the number means (`monitor.note.*`; Pato, 2026-12-19), four across from `lg`, a 2×2 block below it. The server computes every number from the raw rows on the first, unfiltered load and stores none; a filtered page shows none. A number an older server does not send reads "—".

| Page | Numbers |
|---|---|
| Customers | Customers · Bills (the paid ones) · Spent · You owe (the credit guests hold here, for food, products or services) |
| Views | Views · Opens · Likes: three, across the whole row (Pato, 2026-12-19, MESITA-7496); shares are not shown |
| Bills | Bills · Billed · Paid in credit · Tips |
| Prepayments | Vouchers sold · Guests paid ("You got …" under it: the price less Mesita's recorded share) · Bonus given · Refunded |
| Gifts | Gifts sent · Received · Waiting · Taken back |
| Payouts | Available · Pending · On the way · Paid out, live from Stripe in each currency the account holds; a Stripe failure drops the numbers, never the list |

## The period

A select with a calendar sits in the header, before Export (MESITA-7763): **Last 7 days · Last 30 days · Last 90 days · All time**, rolling windows (MESITA-6863; `components/place-manage/PeriodPicker.tsx`). The numbers, the table, the later pages and the Export all follow it.

- **The server cuts, never the page.** It sends `period` (`7d`, `30d`, `90d` or `all`) to `business-place-monitor-list`. The function filters the rows and the raw rows behind the four numbers (`_shared/business/monitor-period.ts`).
- **Remembered per browser.** The pick lives in the `mesita.monitor.period` cookie, so the server reads it on the first frame; a `?period=` in the address wins over it. With no pick the page opens on Last 30 days; a caller that sends none gets all time.
- **Every Activity sub-page** has it (MESITA-6753, then MESITA-6754 for the rest and the phone):
  - Bills, Prepayments, Gifts and Card payments: `business-place-monitor-list`. The card's own events: `business-rewards-events-list`.
  - **Customers** (decision, reversible): the guests seen in the period (`last_seen` in it); what the place owes each stays as of now.
  - **Views:** the totals (Views sums `place_impressions_sources`), the analytics (`place_views_summary(p_place_id, p_since)`, `place_impressions_sources`), the chart's days (`place_views_days`, `place_impressions_days`) and the log follow it.
  - **Reservations:** by the day of the ask, not the booked day.
  - **Bids:** History and the four numbers count bids sent in the period; Live stays live.
  - **Payouts:** payouts Stripe created in the period (`created[gte]`); the balance is always now.
  - **Phone:** one picker in the header for every page, remembered on the device (`features/business/monitor/period.ts`).

## The table

`MonitorTable` draws one white card: the title and count at the top; the guest column on the left (face, name, the guest's #code; a bank on Payouts), fixed while the table scrolls sideways; amounts right-aligned; one status box at the right in the ticket colours (card payments say their status as a word). At the bottom, "Showing N of M" and **Older**, which loads the next page (lists 50 rows at a time; Payouts ten payouts per Stripe read). M is the server's count when it has one; the opens log has none, so it reads "Showing N" until the end.

The words, formats and links every list shares are `lib/monitor.ts` and the `monitor-*.ts` files it gathers. The columns are `lib/monitor-columns.ts`, one definition per table for both the screen and the CSV; a `csvOnly` column is in the file only. Filters: `?id=` shows one row and `?customer=` one guest, with a banner and Show all. Times print in the place's timezone, day before month, 24-hour.

**At phone width** (below `lg`) the table becomes one card of rows, so nothing scrolls sideways: the face and name with one grey sub-line (#code and When), the main amount and status on the right, and the other columns as label-and-value lines under it, leaving out any that say "—". A column's `phone` key places it (`main`, `sub`, `hide`).

## The row modal

Any row but a Rewards or Injections one opens `RowModal`, a native `dialog`, centred on a computer, a bottom sheet on a phone; Esc, ✕, the backdrop and Back close it; and the open row is `?open=<id>`. Rows carry no links: names, chips and linked cells are the modal's buttons (the customer card, all of a guest's records, the related bill, payment or voucher, the other guest on a gift). Bills shows the breakdown; Customers the guest's figures with buttons to their Bills, Vouchers, Opens, Gifts and Payments, and **Report guest**; Payouts its status, dates and failure reason. Report guest swaps the figures for one field, "What happened?", and Send (`business-guest-report`, up to 1,000 characters): only Mesita reads it, on Admin › [Reports](../admins/reports.md), and the guest is not told. There is no Refund on any row. A closed account reads "Deleted guest": closing an account keeps its bookings, bills, credits, gifts and payments as history and clears the person's details.

## Export

Export (top right of the page, `components/place-manage/ExportButton.tsx`) writes a CSV that Excel opens, with the screen's filters, up to 5,000 rows. It asks the list function with `no_analytics: true` so the number reads are skipped. Every file but Payouts starts with Guest name and Customer no. and writes each date as ISO-8601 in the place's time with its offset (2026-11-21T14:32:05-06:00). Payouts adds the currency, why it failed and the payout id.

## Where the data comes from

| Function | Serves |
|---|---|
| `business-place-customers-list` | Customers (`place_customers`) |
| `business-place-views-get` | The Views page's numbers: `impressions` is Views, `views` is Opens |
| `business-place-views-log-list` | Opens' and Likes' logs (`place_views_log`) |
| `business-place-reservations-list` | Reservations |
| `business-place-monitor-list` | Bills (`visits`), Prepayments (`vouchers`), Gifts, Card payments (`kind`), each row with the ids it relates to |
| `business-rewards-events-list` | Rewards |
| `business-place-advances-list` | Advances |
| `business-place-payouts-get` | Payouts, live from Stripe; a missing account or a Stripe failure is an answer, never a 500 |
| `business-bid-list` | Bids |

Guests reach these pages as per-place keys (`place_customer_key`); the email and member id stop at the function. The phone's Business side draws the same pages ([Mobile app](../mobile-app/README.md)).

Gone, do not rebuild: Stories, the Credits ledger page and the VIP marks.
