# Approvals and the People pages

Approvals is where Mesita decides how much prepaid balance each place's guests may hold, and where it can stop or close a place. The People pages list everyone the platform knows: guests, the people who run places, and those waiting to be verified. This page says what each page shows and does; the rules behind them live in their own folders.

## Approvals

**Approvals** (`/credit-lines`; Activations, Commerce and Credit Lines before MESITA-7407) is a row of Revisions. It receives the [balance limits](../credit-lines/README.md) places ask for. While requests wait, its rail row carries a badge such as "3 · oldest 2d". The page reads `admin-credit-lines-list`. It is `CreditLinesClient.tsx`, with one file a tab (`RequestsTab.tsx`, `AllPlacesTab.tsx`, `ClosuresTab.tsx`, `SignalsTab.tsx`), and what it reads from a row in `credit-lines-model.ts`, pinned by `credit-lines-model.test.ts`. It has four tabs, each one table whose State is a column, with one button at the end of a row (Pato, 2026-12-18, MESITA-7449).

### The Requests tab

Every request, waiting ones first. What each row shows, what Approve, Reject and Grant do, and how staff decide are in [Approvals](../credit-lines/staff-decision.md). There is no End: a limit only grows while the Commerce account is open. Approve is off, with the reason beside it, only when the place's currency changed since the request or its guarantor has not signed; a Stripe account that is not ready never stops it.

While the flag `special_vouchers` is on, the tab holds two lists (MESITA-7725): **Standard capacity**, the balance limits, and **Special capacity**, the room for [Special vouchers](../vouchers/special.md). Each title carries how many of its requests wait. Each list reads `admin-credit-lines-list` with its `kind`, and every decision made on it sends that kind to `admin-credit-line-decide`, so approving or rejecting on one list never touches the other; a line of the other kind is refused (`kind_mismatch`) and nothing is written. The Special list has no Used column and no fee range. Beside each request it shows, read only, the voucher credit the place sold in the weeks `admin-voucher-sales-get` covers (12; "At least" when that read was cut short, "Not read" when it failed). Whether the flag is on is asked of the Special door itself: the page reads `admin-special-advances-list`, and while it answers `special_off` the tab is the one list it was, named Requests. The rail badge counts Standard requests only.

A decided request's Details carry the decision log: "Approved / Rejected by (email), (date and time)" with the note, then "Live" with the day it went live. A limit granted by hand names its granter; one whose admin account is gone shows the date only.

### The All places tab

Every place with a Stripe account: its state (Open or Closed), limit, what guests hold and percent used. **Manage** opens what Mesita may do to it under its row. **Grant balance limit** is below the table; while `special_vouchers` is on it has a Kind box and grants Special capacity too, which is how a pilot place gets its first. `/payments-config/credits-limit` redirects here.

- **Mesita allows** holds two switches, **Vouchers** and **Pay Bill**, set through `admin-place-offers-set`. These are Mesita's switches, above the owner's own (which are not shown here). Each change confirms first; turning one off says what it stops and needs a note. An off switch reads "Off. Last changed by (email), (date and time)" with the note.
- **Closure** holds **Close place**, **Reopen** and **Statement**:
  - **Close place** confirms first, naming the place and what it owes today (its outstanding, at face value), says what stops, and needs a note. It calls `admin-place-close`, which stamps the place closed, hides it and turns both switches off in one transaction. A closed place reads "Closed (date) by (email)" with the note.
  - While a place is closed, its switches cannot be turned on (the server refuses `place_closed`). **Reopen**, behind a confirm with a required note, calls `admin-place-reopen`: the closure is cleared; the place stays hidden and both switches stay off, to be turned back on by hand.
  - **Terminate** (`CommerceAccountCell.tsx`, only while the `commerce_terminate` flag is on) shows on a place whose Commerce account is open. Its confirm reads from `admin-commerce-terminate` what the place will owe, how many guests hold credit and which gift links and bids close, needs a note, says it cannot be undone, and ends the account for good ([Terminate a Commerce account](../credit-lines/terminate-a-commerce-account.md)). An ended account reads "Commerce account 1: Payment due", when it ended, what it owes and its payment (who paid, its state, the day it arrives, Stripe's real fee), from the list's `commerce_account`. While it owes, **Record a transfer** takes the amount that arrived, its reference and a note, and settles the debt at once ([Pay the debt](../credit-lines/pay-the-debt.md#a-bank-transfer)).
  - **Collection** (`CollectionPanel.tsx`, same flag) shows on an ended account and opens under its row: send the debt to an agency or law firm, or take it back, add a notice given by hand, download the case file in Spanish or English, and read the history and the notices ([In collection](../credit-lines/collection.md)).
  - **Open a new account** shows only on a place whose last Commerce account is Settled. It confirms first, needs a note, and calls `admin-commerce-account-open`; the new account starts with no accepted terms, no balance limit and no debt.
  - **Statement**, on any place, open or closed, shows under the row what the place owes in its open Commerce account, from `admin-place-closure-statement-get`: each guest by name (or "No name yet", or "Deleted account"), their balance at the place and any open gifts in it, purchases still being paid shown apart, and "Total outstanding" once. A place that owes nothing reads "No guest holds credit here". **Download CSV** saves the same rows and total.

### Advances

Under Manage, only while the flag `special_vouchers` is on (`AdvancesPanel.tsx`, what it reads and sends in `advances-model.ts`, pinned by `advances-model.test.ts`). An advance is a payment Mesita made to a place by bank for credit the place then sells as Special vouchers. Nothing here moves money: each action stores what was already paid.

- **Selling: yes** or **Selling: no** with the first reason: the feature is off, the switch that collects Mesita's share is off, the place has no live Special capacity, its Commerce account is closing, the owner or the guarantor has not signed, its advance is paused, or no advance has room. Beside it: the Special capacity, the open face and the room for a new advance.
- **The list**, from `admin-special-advances-list`: when it was recorded and its bank reference, paid, face, sold, left and status (Selling, Sold out, Paused, Closed).
- **Record an advance** takes the amount paid, the face (empty means twice what was paid) and the bank reference, and calls `admin-special-advance-record`. A face that does not fit is refused with its numbers: the Special capacity, what is already linked, the open face, what was asked and the most that fits. The same reference twice records nothing. The amounts and the reference cannot be changed or removed afterwards.
- **Pause** stops an advance's sales and **Resume** starts them again (`admin-special-advance-status`); both can be undone by the other.
- **Close** confirms first, showing the face value Mesita gives up, and needs a reason. It cannot be undone: the face left is never sold, and the place owes nothing for it. Credit already sold stays the guests'.
- **Mesita's share owed** lists the purchases where a share is owed either way. **Settle** takes the bank reference of what Mesita returned to the place after a refund or a lost dispute (`admin-special-share-settle`) and cannot be undone. What a place owes Mesita is shown and has no action yet.

The bonus and the shares (`special_config`) are not edited in the console.

### The Closures tab

`?tab=closures`, one table from one read (`admin-closures-list`): the place, its State, why, and the credit its guests still hold.

- **To check**: places guests reported closed or Google calls closed. **Review** offers **Still open** (`admin-closed-reports-dismiss`) and **Close place**, with a note. The guests' reports are the `place_closed` rows of [Reports](reports.md), answered only here.
- **Closed**: Mesita refunds none of that credit, and nothing here moves money. A closed place is reopened under All places.

### The Signals tab

`?tab=signals`, one table from one read (`admin-place-signals-list`): places with a Commerce account that guests reported closed or not accepting credits, or that Google calls closed. Columns: Place, Signal, Reports (how many guests, since when), Guests hold, Commerce. **Review** offers **Dismiss reports** (a note is required) and **Stop voucher sales** (Mesita's Vouchers switch). It never terminates. The threshold that sorts a place first is on Settings › Pricing. All of it is in [Signals that a place stopped](../closure/signals.md).

What closure means for guests and money is in [Closure](../closure/README.md). Mesita's fee is on Settings › Pricing ([Settings](configurations.md)).

## People

Reports has its own page, [Reports](reports.md). The other three are read-only lists. Referrals has no page: it left the console with the program (Pato, 2026-12-17, MESITA-7269; [Referrals](../referrals/README.md)).

- **Consumers** (`/consumers`, `admin-consumers-list`): every guest account, newest first; a closed account stays in the list, its State reading Closed and the day (MESITA-7323). Name, member number, email, phone, verified Instagram, how the account signs in (Apple, Google, Phone or Email, from Supabase Auth's own record) and when they joined, with a search over the whole list. See [Consumers](../consumers/README.md). The list shows no reservation count and no places managed since MESITA-7371; `admin-consumers-list` still returns both. An open account that is not the test guest ends in **Delete account** (`admin-consumer-delete`, MESITA-7377): the guest's own close, run by the admin, with a confirm that names the guest; see [Closed by an operator](../consumers/closing-an-account.md#closed-by-an-operator).
- **Commerces** (`/commerces`, `admin-commerces-list`): one row per [Commerce account](../credit-lines/commerce-accounts.md), newest opening first, so a place that has had two reads twice. Each row has the place (its name opens it in the Business app), the account's number, its state (Open, Payment due, In collection, Payment clearing, Settled), when it opened and ended and who ended it, what it owes, and the place's Stripe account (`acct_…`, whether it charges cards and pays out). The Stripe connection is the place's, so it shows only on the place's newest account, and only in the payments mode now set. A search box filters by place, state or Stripe account. The page only reads: approving a limit, ending an account and opening another stay on Revisions › Approvals.
- **Managers** (`/managers`, `admin-members-list`): one row per person and place, so someone who runs three places reads three times (MESITA-7416). A person is their email, else their phone (no name, no member number, MESITA-7371); then the place, their role, how they proved it and since when. Revoked seats are left out. See [Managers](../managers/README.md). A search box filters by email, phone or place, and each place's name opens the place in the Business app (MESITA-7323).
- **Verifications** (`/verifications`, `admin-verifications-list`): everyone who asked to run a place, in one table (MESITA-7449): those waiting first, oldest first, at most 200 (a notice then says more are waiting), then the newest 50 decided. State is a column: Waiting, Approved or Rejected. **Review** opens the place's Admin tab in Mesita Business, where the decision is made with a note. The rail shows how many wait, read by `/api/verifications-badge` on every navigation (MESITA-7323). See [Verifications](../verifications/README.md).
