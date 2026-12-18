# Commerce and the People pages

Commerce is where Mesita decides how much credit each place may sell ahead of being paid, and where it can stop or close a place. The People pages list everyone the platform knows: guests, the people who run places, and those waiting to be verified. This page says what each page shows and does; the rules behind them live in their own folders.

## Commerce

**Commerce** (`/credit-lines`; the row read Credit Lines until MESITA-7364) is a row of Revisions. While requests wait, its rail row carries a badge such as "3 · oldest 2d". The page reads `admin-credit-lines-list`. It is `CreditLinesClient.tsx`, with a row's details in `CreditLineDetails.tsx`, the All places tab in `AllPlacesTab.tsx`, and what it reads from a line (the answers, the decision log, the earlier lines, why Approve is off) in `credit-lines-model.ts`, pinned by `credit-lines-model.test.ts`. How a place requests and signs a line, and what a line allows, is in [Credit lines](../credit-lines/README.md).

It has two tabs.

### The Credit lines tab

Three lists, each row showing Place · US$ size and local amount · Rate (date) · Signed · Stripe · Current limit · Used (outstanding as a percent of the limit), then its actions (History: its status):

- **Pending**: requests to decide. Empty while requests are switched off (`credit_requests`): a place's line comes with its Credit Account and is Live at once. **Approve** or **Reject** (a note is required; the place reads it) through `admin-credit-line-decide`. Approve is disabled, with the reason on hover, when the place's Stripe account cannot charge in the server's mode or the place's currency has changed since the request.
- **Live**: lines in force. **End** needs a note.
- **History**: rejected, withdrawn and ended lines, and every line of a Commerce account that is no longer open ([Commerce accounts](../credit-lines/commerce-accounts.md)).

**Details** (or "Risk, answers and details") on a row opens the request's questionnaire answers (read-only, each under the label it was asked with; "No answers" on a line without them), the account's age, its last 30 days of voucher sales, its last 90 days of refunds and disputes, and the fee and terms it was shown. A Pending row also lists the place's earlier lines, oldest first (size, local limit, approved on, used, remaining, ended), or "First request".

Live and History rows carry the decision log: "Approved / Rejected / Ended by (email), (date and time)" and the note. A line granted by hand names its granter; a line whose admin account is gone shows the date only.

**Grant credit line** gives a place a line by hand (place, amount in its currency, note) through `admin-credit-line-grant`.

The End dialog and the notice after Approve, Reject or End state the place's limit in the place's own currency. A line in another currency than the place's does not count toward the limit; its End dialog says so, and that ending it leaves the limit unchanged.

### The All places tab

Every place with a Stripe account: its limit, outstanding and percent used, then two columns of actions. `/payments-config/credits-limit` redirects here.

- **Mesita allows** holds two switches, **Vouchers** and **Pay Bill**, set through `admin-place-offers-set`. These are Mesita's switches, above the owner's own (which are not shown here). Each change confirms first; turning one off says what it stops and needs a note. An off switch reads "Off. Last changed by (email), (date and time)" with the note.
- **Closure** holds **Close place**, **Reopen** and **Statement**:
  - **Close place** confirms first, naming the place and what it owes today (its outstanding, at face value), says what stops, and needs a note. It calls `admin-place-close`, which stamps the place closed, hides it and turns both switches off in one transaction. A closed place reads "Closed (date) by (email)" with the note.
  - While a place is closed, its switches cannot be turned on (the server refuses `place_closed`). **Reopen**, behind a confirm with a required note, calls `admin-place-reopen`: the closure is cleared; the place stays hidden and both switches stay off, to be turned back on by hand.
  - **Terminate** (`CommerceAccountCell.tsx`, only while the `commerce_terminate` flag is on) shows on a place whose Commerce account is open. Its confirm reads from `admin-commerce-terminate` what the place will owe, how many guests hold credit and which gift links and bids close, needs a note, says it cannot be undone, and ends the account for good ([Terminate a Commerce account](../credit-lines/terminate-a-commerce-account.md)). An ended account reads "Commerce account 1: Payment due", when it ended, what it owes and its payment (who paid, its state, the day it arrives, Stripe's real fee), from the list's `commerce_account`. While it owes, **Record a transfer** takes the amount that arrived, its reference and a note, and settles the debt at once ([Pay the debt](../credit-lines/pay-the-debt.md#a-bank-transfer)).
  - **Collection** (`CollectionPanel.tsx`, same flag) shows on an ended account and opens under its row: send the debt to an agency or law firm, or take it back, add a notice given by hand, download the case file in Spanish or English, and read the history and the notices ([In collection](../credit-lines/collection.md)).
  - **Open a new account** shows only on a place whose last Commerce account is Settled. It confirms first, needs a note, and calls `admin-commerce-account-open`; the new account starts with no signature, no line and no debt.
  - **Statement**, on any place, open or closed, shows under the row what the place owes in its open Commerce account, from `admin-place-closure-statement-get`: each guest by name (or "No name yet", or "Deleted account"), their balance at the place and any open gifts in it, purchases still being paid shown apart, and "Total outstanding" once. A place that owes nothing reads "No guest holds credit here". **Download CSV** saves the same rows and total.

### The Closures tab

`?tab=closures`, from one read (`admin-closures-list`), in the order the work happens:

- **Places to check**: places guests reported closed or Google calls closed, with **Still open** (`admin-closed-reports-dismiss`) and **Close place**. The guests' reports are the `place_closed` rows of [Reports](reports.md), where each can be answered too.
- **Closed places**: each with the credit its guests still hold. Mesita refunds none of it, and nothing here moves money.

What closure means for guests and money is in [Closure](../closure/README.md). Mesita's fee is on Settings › Prices ([Settings](configurations.md)).

## People

Reports has its own page, [Reports](reports.md). The other three are read-only lists. Referrals has no page: it left the console with the program (Pato, 2026-12-17, MESITA-7269; [Referrals](../referrals/README.md)).

- **Consumers** (`/consumers`, `admin-consumers-list`): every guest account, newest first; a closed account stays in the list with a Closed chip and the day it closed (MESITA-7323). Name and member number, email, phone, verified Instagram, how many places they manage, and when they joined, with a search over the whole list. See [Consumers](../consumers/README.md). Since MESITA-7323 each guest also shows how the account signs in (Apple, Google, Phone or Email, from Supabase Auth's own record) and the month's reservations used against their limit ("3 of 10"; the count is `reservation_month_used`'s, read for everyone at once by `monthReservationsUsed` in `_shared/admin/reservations-list.ts`, and the limit is the guest's override, else Admin › Settings › Limits). That count is a link to the guest's own tickets on Activity › Reservations (`/manage-reservations?guest=<id>`, MESITA-7325).
- **Commerces** (`/commerces`, `admin-commerces-list`): one row per [Commerce account](../credit-lines/commerce-accounts.md), newest opening first, so a place that has had two reads twice. Each row has the place (its name opens it in the Business app), the account's number, its state (Open, Payment due, In collection, Payment clearing, Settled), when it opened and ended and who ended it, what it owes, and the place's Stripe account (`acct_…`, whether it charges cards and pays out). The Stripe connection is the place's, so it shows only on the place's newest account, and only in the payments mode now set. A search box filters by place, state or Stripe account. The page only reads: approving a line, ending an account and opening another stay on Revisions › Commerce.
- **Managers** (`/managers`, `admin-members-list`): one block per person who runs a place on Mesita Business, with each place they run, their role, how they proved it and since when. Revoked seats are left out. The subtitle counts people and distinct places. See [Managers](../managers/README.md). A search box filters by name, member number, email, phone or place, and each place's name opens the place in the Business app (MESITA-7323).
- **Verifications** (`/verifications`, `admin-verifications-list`): everyone waiting to be confirmed as running a place, oldest first, at most 200 (the subtitle then says more are waiting). Each request shows the place, the role asked for, how long it has waited, who is asking (name, phone, Instagram, member number) and their note, then two links: **WhatsApp** to the request's number (no link when the number has no country code) and **Open the place to approve or reject**, which opens the place's Admin tab in Mesita Business, where the decision is made with a note. An empty list reads "No one is waiting to be verified." See [Verifications](../verifications/README.md). Under the queue, **Decided** lists the newest 50 requests already approved or rejected, with who decided and their note (`listDecidedVerifications`), and the rail shows how many wait beside Verifications, read by `/api/verifications-badge` on every navigation (MESITA-7323).
