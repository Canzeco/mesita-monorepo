# Partner accounts

A place is the big box. It holds the profile, the photos, the reviews and the reservations, and it is never replaced. Its **Partner account** is a medium box inside it: everything that lets the place sell credit on Mesita. A place has none until it first connects Stripe, and it may have several over the years, but only one is open at a time. When one ends, nothing in it moves: it stays as history, and the next one starts empty.

The life of one account is drawn in [Partner account](../diagrams/commerce-account.md).

## What is in which box

| Box | What it holds |
| --- | --- |
| The place | Profile, photos, reviews, reservations, team, Premier, the switches, the one Stripe connection |
| Its Partner account | The signed terms and the guarantor's signature, the balance limit, the vouchers and bids sold, the credit guests hold, the gifts in transit, the credit spent on bills |

The Stripe connection is one per place (`place_payment_accounts`), not one per Partner account, because a place may keep the same Stripe account when it opens another Partner account. The owner confirms it again each time.

Cash bills, reservations and everything else that moves no credit store no Partner account. Activity still says which one a bill belongs to (below).

## The record

`commerce_accounts` has one row per account: the place, its `number` (1, 2, 3 and so on), its `status`, when it opened and who opened it. A terminated account also keeps who ended it (`terminated_by`, `terminated_role`, `owner` or `staff`), when, why, the Stripe mode, the amount owed fixed at that moment (`owed_cents`, `owed_currency`) and when it was settled. Only Edge Functions read it: row level security is on with no policy.

`status` is one of `open`, `payment_due`, `in_collection`, `clearing` and `settled`. Setting up, Selling and Paused are not stored: the server works them out ([Partner account](../diagrams/commerce-account.md)). `not_recovered_at` marks an account in collection whose money staff [could not recover](collection.md#when-the-money-cannot-be-recovered); the database clears it on any move out.

The database holds these rules, whoever writes:

- One open account per place.
- An account is born open, numbered in order, and only when the last one is settled.
- Nothing returns to open. The legal moves are open to payment due or settled; payment due to in collection and back; either of them to clearing; clearing to settled, or back to payment due. Settled goes back to payment due in one case: the payment that settled it was refunded or disputed, and no other payment stands.
- The place, the number, the opening and the facts of a termination are written once.
- A terminated account is never deleted, and neither is an account that any contract, line or credit names.

An account ends by [Terminate](terminate-a-commerce-account.md), built and off behind the flag `commerce_terminate`; until it is on, every account is open. What each guest is owed from an ended account is a row of `commerce_refunds`, and their sum is the account's `owed_cents`. The place [pays that debt](pay-the-debt.md) by card, or by a transfer staff record; every payment is a row of `commerce_debt_payments`. If it does not pay, staff can send the account [to collection](collection.md).

## Everything names its account

Six tables carry `commerce_account_id`: `loyalty_cards_contracts` (the signature), `place_credit_lines`, `wallet_purchases`, `wallet_entries` (the ledger), `wallet_gifts` and `wallet_payments`. A trigger, `internal.commerce_account_stamp`, fills it when the row is written, so no Edge Function has to:

1. From the row's own source first: a ledger entry takes the account of its purchase, payment, gift or bill, and a voucher in a basket takes the first voucher's. Money that lands late stays in the account it was sold in, even after that account ends.
2. Otherwise the place's open account. A place that never had one gets account 1 there and then.
3. If the last account is terminated, the row is refused with `commerce_account_terminated`.

A row that names another place's account, or one that disagrees with its source, is refused with `commerce_account_mismatch`. A row never moves to another account.

## Every row of Activity says its account

A place keeps all its [Activity](../business-app/monitor.md) when an account ends: nothing is deleted, moved or hidden, and the rows of the next account join the same lists. Each bill, voucher, gift, card payment, bid and payout comes with the Partner account it happened on (its number) and the Stripe account behind it (`acct_…`).

`place_activity_accounts(place, kind, ids)` answers it when the page is read, in this order:

1. **What the row stores.** A voucher, a card payment and an accepted bid name both accounts. A paid bill takes them from its payment.
2. **The dates, for what it does not store.** A cash bill, a bill nobody paid, a bid nobody took and the Stripe side of a gift take the last Partner account opened by then and the Stripe account the place had then. Both histories are write-once (`opened_at`, and `archived_at` of a Stripe account that was replaced), so the answer never changes, and no money row is rewritten to hold it.

A row from before the place's first Partner account, or its first Stripe account, names none.

**Payouts** are Stripe's, so they are read live on every Stripe account the owner may read (`place_payout_accounts`). One belongs to the last Partner account that had charged a card there when Stripe made it. A former owner's Stripe accounts are left out: their payouts went to their bank.

## Only the open account counts

A guest's balance, the place's outstanding, its limit, its live lines, its live signature and what it may sell are all read from the open account. A place with no open account owes nothing new, has a limit of zero and sells nothing.

- **A guest's credit belongs to one account.** Credit from account 1 cannot be spent at account 2: once account 1 ends it is locked, shown apart as what the guest is owed. A guest who buys again after a new account opens starts a new balance.
- **A gift link from a terminated account** went back to its sender when the account ended; a link that could not reads as gone.
- **The nightly check** looks for negative balances account by account, so one account can never hide a hole in another.
- **Dated figures stay whole.** What a place sold and how many guests bought are the place's history, across all its accounts; only what it owes now is the open account's.

An old account is readable by staff: its lines stay under History on Admin › Approvals. Every place's newest account and its state, with the ones before it, is one row of Admin › Objects › Partner Accounts (`admin-commerces-list`), which only reads ([Partner Accounts](../admins/partner-accounts.md)).

## Opening another account

Staff open it, never the owner. On Admin › Revisions › Approvals › All places, a place whose last account is Settled shows **Open a new account**, with a confirm and a required note. `admin-commerce-account-open` (super admins only) calls `commerce_account_open(place, admin, note)`, which takes the place's locks and refuses with a code:

| Code | Meaning |
| --- | --- |
| `note_required` | A note of up to 500 characters says why |
| `no_account` | The place never had one; its first opens when it connects Stripe |
| `already_open` | Its account is open |
| `not_settled` | The last account still owes money (`status` says where it is) |
| `place_closed` | Mesita closed or deleted the place |
| `not_operating` | Google does not say the place is operating (`business_status` must be `OPERATIONAL`) |
| `not_found`, `bad_request` | No such place, or a bad call |

Opening it turns Mesita's two switches (Vouchers and Pay Bill) back on, which the end had locked off. The new account starts empty:

- **No signature.** The owner signs the Partner agreement again ([Sign the Partner agreement](sign-the-commerce-account.md)), and where the text asks for one, so does a [guarantor](the-guarantor.md).
- **No balance limit.** The owner asks again, from US$1,000 or US$10,000, whatever the last account reached ([Request a balance limit](request-a-credit-line.md)).
- **No debt and no guests' credit.**
- **Stripe waits for the owner.** Card payments stay off until the owner keeps the connected Stripe account or connects another, with the same step a new owner takes ([Connect Stripe](../stripe-connect/connect-stripe.md#a-new-owner)).

The opening is kept in the operator log with the note.

## What is not a new account

- **A new owner.** The same Partner account goes on: the new owner confirms Stripe and signs the agreement, and the place's debt to its guests stays the place's.
- **Another Stripe account.** Changing the bank side never changes the Partner account.
- **A closed place.** Closing is about the place and can be undone; its Partner account stays open with its debt ([Closing a place](../closure/closure.md)). Terminating is about the account and cannot.
- **Two endings.** Ending the account leaves the place on Mesita: its profile, Premier, reservations and team stay. Removing the place needs the account ended first: Remove is refused while it is open and signed, or still owes ([Removing a place](../managers/joining-and-handing-over.md#removing-a-place)). No signal ends an account by itself ([Signals](../closure/signals.md)).
- **Switching vouchers off.** The switches stop sales; the account goes on.
