# Accept a credit line

> **Switched off** (MESITA-7239, the flag `credit_requests`). The Commerce agreement brings a place's credit ([Sign the Commerce agreement](sign-the-commerce-agreement.md#what-the-signature-brings)), so no place can send a request: the door answers 409 `requests_closed` and no screen offers one. What follows is built and works as written when the flag is on ([the plan](../../future/credit-requests.md)).

After Mesita approves a request ([Staff decide a request](staff-decision.md)), the owner accepts the amount with one recorded click on Business › Commerce, on the web or the phone. Only then are the rate, the local amount and the terms fixed and the line live. The Commerce agreement is the place's one signature ([Sign the Commerce agreement](sign-the-commerce-agreement.md)); accepting a line is not a second signature but a recorded acceptance of its amount under it. Whether that click is legally enough is the lawyer's question; the click ships meanwhile.

## What the owner sees

While a line waits, its state is `to_accept`. The Credit line row reads "Mesita approved US$1,000 · accept it to make it live" with **Accept** (an editor reads that the owner accepts it); on Onboard, step 3 reads the same with **Accept**. Accept opens one confirm: the US-dollar size, its amount in the place's currency at today's ECB rate (the rate the page read, from the catalog), that the amount is fixed for the life of the line, and that the click is recorded under the Commerce agreement and the credit line terms version. "Not now" closes it; nothing changes.

## The door

`business-credit-line-accept` (`_shared/business/credit-line-accept.ts`), owner or Mesita staff only. Its body names the line, the rate date the confirm showed (`fx_date`) and the terms version (`terms_version`). In order:

- `not_owner` (403); `not_found` (404) when the line is not the place's in the payments mode;
- a line already accepted answers itself (`replay: true`), before anything else is read;
- `not_approved` (409, `status`) for a line that is pending, rejected, withdrawn or ended; `commerce_account_terminated` (409) for a line of a [Commerce account](commerce-accounts.md) that is no longer open;
- `currency_mismatch` when the place's currency is no longer the line's; `stripe_not_charging` and `needs_contract` from the onboarding state, read fresh;
- `needs_guarantor` (409) when the signed Commerce agreement asks for a [guarantor](the-guarantor.md) and none has signed; the text in force asks for none;
- `terms_changed` (409, the current version) when the confirm showed another version;
- `fx_unavailable`, `fx_stale` (503), and `rate_changed` (409, with the day's `fx_rate`, `fx_date` and `local_cents`) when the confirm showed another day's rate or none. The page reads the new amount and waits for a new click.

A place that sells in US dollars accepts at the identity rate, whatever date it names.

## What is fixed

`place_credit_line_accept` writes, under the row lock, re-checking the state, the currency and Stripe: `fx_rate`, `fx_date`, `fx_source`, `local_cents` (the US-dollar size at the day's rate), `terms_version` and its `text_sha256` (read from `credit_terms`), and the record of the click: `accepted_at`, `accepted_by`, `accepted_by_email`, `accepted_ip` (the platform's address header, as the Commerce agreement signature reads it) and `accepted_user_agent`. The guard trigger lets those columns change only in that one update, on an approved line that has not ended, and never after.

From that moment the line is in `place_credit_lines_live`, so it counts in the limit, in the chain and in the buy's gate ([Capacity](capacity.md)), and the ledger draws on it. Before it, the line adds nothing.

## Lines that need no click

The line that comes with the Commerce agreement is accepted by the signature itself. A line inserted already approved, a grant or a carried-over line, is accepted when it is written. Lines approved before acceptance existed kept their stored numbers and count as accepted at their approval.
