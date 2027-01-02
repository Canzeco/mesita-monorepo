# Capacity

Capacity is how much more prepaid balance a place may sell right now: its limit minus its outstanding. The limit is the sum of its live lines; the outstanding is the credit its guests hold there, plus gifts sent and not yet claimed, plus purchases still being paid. Lines are revolving and work oldest first, both when credit is sold and when it is repaid. Every screen and door that needs the number reads the same two database functions. Both count the place's open [Partner account](commerce-accounts.md) only: the lines and the debt of an earlier account never add to either.

## The two numbers

- `place_credit_limit(place, livemode)` is the limit: the sum of `local_cents` of the place's live lines (`place_credit_lines_live`: in the open Partner account, approved, gone live, not ended) in that Stripe mode and the place's currency (`place_credit_limit_info` answers the detail). An approved one still waiting for Stripe adds nothing and is not in the chain.
- `wallet_place_outstanding(place, currency, livemode)` is the outstanding: what the place's open account owes its guests on the ledger, plus open gifts (`wallet_gifts` not yet claimed or taken back), plus purchases still being paid that are on hold.
- Available = limit − outstanding. The owner reads it first on Business › Partner, as the balance bar ([Payments](../business-app/payments.md#the-balance-bar)); the guest reads it in one small line where they buy.
- One guest holds at most the credit of 10 Big vouchers at one place, bonus included (`guest_credit_room`, refused as `guest_cap`; [The order and the fee](../credits/the-order-and-the-fee.md)). A guest never owes: they pay first. The place's own room bounds them too.

The buy door, the offer read (`readCreditRoom`), and Business › Partner all read these, so they never disagree. The closure statement reads the same open account and leaves out the purchases still being paid.

## Two kinds of line

A line is `standard` or `special` (`place_credit_lines.kind`, MESITA-7712). The kind is set on insert, and a trigger refuses any change to it.

- **The limit is the standard lines.** `place_credit_lines_live(place, livemode)` answers standard lines only, so `place_credit_limit`, `place_credit_limit_info`, `place_credit_line_chain` and the room every sale reads ignore special lines. A live special line raises none of them.
- **Growth capacity** is `place_special_limit(place, livemode)`: the sum of `local_cents` of the place's live special lines. `place_credit_lines_live(place, livemode, kind)` answers the lines of one kind.
- **Every voucher and bid draws on standard lines only.** Nothing sold today draws on a special line: the sale that did was deleted (MESITA-8250).
- **One outstanding.** `wallet_place_outstanding` is everything the place owes its guests. The offer's stock, the buy door, the bids' room, the closure statement and the owner's page all measure against it. The database's own sale check still subtracts credit linked to special lines (`place_standard_outstanding`); there is none, so the two are the same number, and MESITA-8254 drops it.
- **Growth capacity is used by** the face still open on [advances](mesita-capital.md). A new advance is refused when its face does not fit in what is left, or when everything the place owes plus every open face would pass the two limits together (`special_limit_exceeded`).

A function that reads `place_credit_lines` names the kind it means or is listed, with its reason, in `tests/database/capacity_kind_readers.test.sql`. The ones that read both kinds on purpose: ending a Partner account ends every line, an approved line of either kind locks the place's currency, and an accepted line of either kind makes the Partner account active.

## Revolving, at face value

A sale draws its face value (price plus bonus) on the place's lines. A spend, a refund or a reversal frees what it takes off. A line is never consumed for good: once guests spend their credit, the room comes back.

## The hold on a purchase being paid

A purchase still being paid counts in the outstanding for its own pay window plus 20 minutes. The pay window is `money_config.guest_pay_window_minutes`, read when the purchase opens and stored on it, so no hold ends while its payment can still succeed.

Two guests racing for the last room get exactly one success: `wallet_open_purchase` reads the limit itself inside the place's lock (`internal.place_capacity_lock`, the advisory key `wallet_purchase_cap`).

## Oldest line first, both ways

Lines are ordered by `signed_at` (when the request was sent), then id. Credit sold draws on the oldest live line with room; one waiting for Stripe is never drawn on. Credit removed repays the oldest line of its own Partner account that is owed, an ended line included. The balance limit terms (`balance-2026-12`) say the same.

Example: lines of MX$10,000 and MX$18,000, and guests hold MX$15,000. Line 1 is full and line 2 has used MX$5,000. A guest spends MX$3,000: line 1 now holds MX$7,000, and the next credit sold draws on line 1's free MX$3,000 first.

## The ledger link

Each ledger entry names the line or lines it moved in `wallet_entry_lines`: a positive amount drew on the line, a negative one repaid it. A trigger on `wallet_entries` writes the links under the place's lock. What no line can hold is a link with no line, so an entry's links always sum to the entry. A gift moves credit between guests and names no line.

`place_credit_line_chain` answers what each line holds now (read in code through `readLineUse`); Business › Partner and Admin › Approvals both read it. The rule lives in SQL only.

## No line, no sales

A place with no live line has a limit of 0 and sells nothing: the guest reads "Not available" on Buy Credits. A place whose lines have all ended while guests still hold credit is the same: their credit stays valid, but nothing new is sold.

## Modes and currency

Test lines, purchases and balances never count in live, and the reverse. Only lines in the place's own currency count toward its limit. The owner picks it when accepting the terms ([The currency](sign-the-commerce-account.md#the-currency)), and it is locked once the terms are accepted or money exists there (a Stripe account, a ledger entry, a payment or a bill), so a guest's balance at a place is always in one currency.
