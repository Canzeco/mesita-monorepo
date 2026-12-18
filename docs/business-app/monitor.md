# Activity

Activity is one page of read-only sub-pages that show a place's records: who its guests are, who looked at it, what they paid, what they bought and gave, and what reached the bank. Every sub-page is the same three things: a header with Export, one row of four numbers (Views has three; Likes, Reservations and Card payments none), and one table. Views, Likes, Reservations and Visits are open to the whole team; Customers, Vouchers and Gifts to the owner, editors and Mesita staff (a viewer is told so, `viewer_only`); Commerce and credits only to the owner and staff (an editor is told they are the owner's, `owner_only`). The records start before the claim: guests' views, likes and shares are kept for every Mesita place, owned or not, and no page filters by the claim date. What each record means belongs to its own system: [Pay bill](../pay-bill/README.md) (visits), [Vouchers](../vouchers/README.md), [Gifts](../gifts/README.md), [Bids](../bids/README.md), [Social](../social/README.md) (views and likes), [Tickets](../tickets/README.md) (statuses and colours).

## The pages

The menu has one **Activity** row (Pato, 2026-12-16, MESITA-7147). It opens one page, **Activity**, whose sub-pages are a row of pills under the header, the pattern Profile uses for Basics, Photos and the rest: **Customers · Views · Likes · Reservations · Visits · Vouchers · Gifts · Payouts**, with **Bids** after Vouchers while the `bids` flag is on (the past ones; live bids have their own menu row). The header says Activity over the open sub-page's one line, and the period picker ends the row of pills. Below 768px the pills are one black select beside the period, as on Profile.

- **Addresses.** Each sub-page is its own address, `/places/<id>/activity/<sub-page>` (`customers`, `views`, `likes`, `bookings` for Reservations, `visits`, `vouchers`, `past-bids`, `gifts`, `payouts`, and `money` for Card payments), so a link, a filter (`?id=`, `?customer=`) and the browser's Back land on the right one. `/places/<id>/activity` opens Customers. The old addresses, one level up, redirect with the query kept (`next.config.ts`). In code every link is built by `placeTabHref` (`lib/routes.ts`), and `placeTabFromPathname` reads the open sub-page; the pills are `components/shell/ActivityTabs.tsx`, drawn by `PlaceTabTitle.tsx` with Profile's pill classes.
- **Card payments** has no pill; links from Customers and Visits reach it, and below 768px the select names it while it is open.
- **Before payments are turned on** (Pato, 2026-12-17, MESITA-7228): every pill shows. Customers, Views, Likes and Reservations work; the money pages wear a small padlock and open one **Activate Commerce first** panel with a button to Commerce ([Overview](overview.md#the-console-grows-with-the-place)).
- **The phone** is the same: one Activity row, and under the header a select of the sub-pages beside the period ([The business side](../mobile-app/business-side.md)).

- **Customers**: a guest is the place's customer when they have any money row here (bill, payment, voucher or credit, gifted credit included) or liked the place, even before a visit. Quiet likes and closed accounts don't count, and signed-out visitors never do.
- **Views**: the log of every open of the place, from `place_events` (written by triggers on `place_activity` and `place_shares`, never overwritten). Every open is a view, a reload included. A share is only a number on top, counting guests. A signed-out open is an **Anonymous user** row, "Anonymous user · 4F2A91", from the guest web's per-browser visitor id (`anonymous_id`), with no face, handle or customer key; a reopen by the same id within 30 minutes is one view. Who is named is Social's rule, in SQL (`place_views_log`): the first name and photo always, the Instagram handle only where Social would show it (`place_shown_handle`: a Public adult's saved, shared handle). The owner sees that handle in full.
- **Likes**: who liked the place, from the same log and by the same naming rule (MESITA-7262). Its count is the table's title; nothing of Views repeats. An unlike removes that guest's likes. The server splits the pages by `list`; older phone builds get both.
- **Reservations** (Pato, 2026-12-18, MESITA-7413): the tables guests asked for here **through Mesita**, newest ask first, whatever became of them. A line under the title says what is missing: bookings from the place's phone or another system are not visible to Mesita. Columns: the name the table is under · Table for (the booked time) · People · Asked · Reference · Status (the ticket catalog's word); the guest's note is in the row's modal. Test-mode tickets are left out. It is read-only and names no member, phone or email; the switch stays on General. The key is `bookings` because `reservations` is General's section.
- **Visits**: bills, linked to the payments that paid them; one SQL rule (`place_visit_rows`) decides which bills count. Columns: When · Outside Mesita · In Mesita (Card · Credit) · Tip · Total · ID · Status. Outside Mesita is cash or the place's own card terminal, and Mesita never knows which (MESITA-7272). A payment never mixes a Mesita card and money outside.
- **Vouchers**: each voucher a guest bought, linked to the credit it added.
- **Gifts**: every gift link at the place: From, To ("Not taken yet" while open), the amount and its status (Received, Waiting, Taken back).
- **Payouts**: payouts to the bank, read live from Stripe on the place's account and the owner's earlier ones; when one does not answer, the others show with a line saying so. Columns: Bank ••last4 · Started (the place's time) · Arrives (Stripe's date, UTC) · Amount · Status, with the failure message in the row's modal. **Open Stripe** joins the header when an account is connected.
- **Card payments**: Stripe card charges only (When · Amount · Status · Visit); cash and credit live on Visits. A payment's amount is the card part plus the tip.

## Which account a row belongs to

Nothing leaves Activity when a Commerce account ends or the Stripe account changes: each bill, voucher, gift, card payment, bid and payout names its own ([how](../credit-lines/commerce-accounts.md#every-row-of-activity-says-its-account)). The row modal ends with **Commerce account** (its number) and **Stripe account** (`acct_…`), and the Export has both columns. The list says nothing while the place has had one Commerce account; from the second, it gains a Commerce account column (`lib/row-account.ts`). Customers, Views, Likes and Reservations belong to the place, so they name none.

## The four numbers

One row (`AnalyticsCard`), four unless the table says fewer: label over number, four across from `lg`, a 2×2 block below it. The server computes every number from the raw rows on the first, unfiltered load and stores none; a filtered page shows none. A number an older server does not send reads "—".

| Page | Numbers |
|---|---|
| Customers | Customers · Visits · Spent · You owe in food (the credit guests hold here) |
| Views | Views · Guests who viewed · Shares |
| Visits | Visits · Bills · Paid in credit · Tips |
| Vouchers | Vouchers sold · Guests paid ("you got …" under it: the price less Mesita's recorded share) · Bonus given · Refunded |
| Gifts | Gifts sent · Received · Waiting · Taken back |
| Payouts | Available · Pending · On the way · Paid out, live from Stripe in each currency the account holds; a Stripe failure drops the numbers, never the list |

Card payments, Likes and Reservations have no numbers.

## The period

A round select sits under the header (MESITA-6728): **Last 7 days · Last 30 days · Last 90 days · All time**, rolling windows (MESITA-6863; `components/place-manage/PeriodPicker.tsx`). The numbers, the table, the later pages and the Export all follow it. The server still takes `week` and `month` (Monday and the 1st, on the place's calendar) from older phone builds (MESITA-6861).

- **The server cuts, never the page.** The page sends `period` (`7d`, `30d`, `90d` or `all`) to `business-place-monitor-list`. The function filters the rows and the raw rows behind the four numbers (`_shared/business/monitor-period.ts`). Rows come newest first, so once one is older than the period the list ends there.
- **Remembered per browser.** The pick lives in the `mesita.monitor.period` cookie, so the server reads it on the first frame; a `?period=` in the address wins over it. With no pick yet the page opens on Last 30 days. A caller that sends no period gets all time; the phone sends its own pick.
- **Every Activity sub-page** has it (MESITA-6753, then MESITA-6754 for the rest and the phone):
  - Visits, Vouchers, Gifts and Card payments: `business-place-monitor-list`.
  - **Customers** (decision, reversible): the guests seen in the period (`last_seen` in it); what the place owes each stays as of now.
  - **Views** and **Likes:** the totals, the analytics (`place_views_summary(p_place_id, p_since)`) and the log follow it.
  - **Reservations:** the tables asked for in the period, by the day of the ask, not the booked day.
  - **Bids:** History and the four numbers count bids sent in the period; Live stays live.
  - **Payouts:** payouts Stripe created in the period (`created[gte]`); the balance is always now.
  - **Phone:** one picker beside the page picker for every page, remembered on the device (`features/business/monitor/period.ts`).

## The table

`MonitorTable` draws one white card: the title and count at the top; the guest column on the left (face, name, the guest's #code; a bank on Payouts), fixed while the table scrolls sideways; amounts right-aligned; one status box at the right in the ticket colours (Views' Action: Viewed grey, Shared blue; card payments say their status as a word). At the bottom, "Showing N of M" and **Older**, which loads the next page (lists 50 rows at a time; Payouts ten payouts per Stripe read). M is the server's count when it has one; the Views log has none, so it reads "Showing N" until the end.

The words, formats and links every list shares are `lib/monitor.ts`, one import over `monitor-types.ts`, `monitor-format.ts`, `monitor-status.ts`, `monitor-voucher.ts` and `monitor-links.ts`. The columns are `lib/monitor-columns.ts`, one definition per table for both the screen and the CSV; a `csvOnly` column is in the file only. Filters: `?id=` shows one row and `?customer=` one guest, with a banner and Show all. Every time prints in the place's timezone, day before month, 24-hour.

**At phone width** (below `lg`) the table becomes one card of rows, so nothing scrolls sideways: the face and name with one grey sub-line (#code and When), the main amount and status on the right, and the other columns as label-and-value lines under it, leaving out any that say "—". A column's `phone` key places it (`main`, `sub`, `hide`). Gifts read "Ana to Luis Mora" with both faces; Payouts read the bank, "Started 9 Dec · arrives 11 Dec", the amount and the status.

## The row modal

A click on any row opens `RowModal`, a native `dialog`, centred on a computer and a bottom sheet on a phone; Esc, ✕, the backdrop and Back close it, and the open row is `?open=<id>`. Rows carry no links: names, chips and linked cells are the modal's buttons (the customer card, all of a guest's records, the related visit, payment or voucher, the other guest on a gift). Visits shows the bill's breakdown; Customers the guest's figures with buttons to their Visits, Vouchers, Views, Gifts and Payments, and **Report guest**; Payouts its status, dates and failure reason. Report guest swaps the figures for one field, "What happened?", and Send (`business-guest-report`, up to 1,000 characters): only Mesita reads it, on Admin › [Reports](../admins/reports.md), and the guest is not told. There is no Refund on any row. A closed account reads "Deleted guest": closing an account keeps its bookings, bills, credits, gifts and payments as history and clears the person's details.

## Export

Export (top right of every Activity page, `components/place-manage/ExportButton.tsx`) writes a CSV that Excel opens, with the screen's filters, up to 5,000 rows. It asks the list function with `no_analytics: true` so the number reads are skipped. Every file but Payouts starts with Guest name and Customer no. and writes each date as ISO-8601 in the place's time with its offset (2026-11-21T14:32:05-06:00). Payouts: Bank · Started · Arrives · Amount (minor unit) · Currency · Status · Why it failed · Payout ID · the two accounts.

## Where the data comes from

| Function | Serves |
|---|---|
| `business-place-customers-list` | Customers (`place_customers`) |
| `business-place-views-get` | Views' and Likes' numbers |
| `business-place-views-log-list` | Views' and Likes' logs (`place_views_log`) |
| `business-place-reservations-list` | Reservations (`reservations`, through `_shared/business/place-reservations.ts`) |
| `business-place-monitor-list` | Visits, Vouchers, Gifts, Card payments (`kind`), each row with the ids it relates to |
| `business-place-payouts-get` | Payouts, live from Stripe; a missing account or a Stripe failure is an answer, never a 500 |
| `business-bid-list` | Bids |

Guests reach these pages as per-place keys (`place_customer_key`), never member ids; the email and member id stop at the function. The phone's Business side draws the same pages ([Mobile app](../mobile-app/README.md)).

Gone, do not rebuild: Stories, the Credits ledger page and the VIP marks.
