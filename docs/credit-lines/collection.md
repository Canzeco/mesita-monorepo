# In collection

A restaurant whose [Merchant account](commerce-accounts.md) ended and who does not [pay its debt](pay-the-debt.md) can be sent to an agency or a law firm. Staff decide it, by hand, and write down who and why. If it cannot be recovered, staff say so and the guests are told. Mesita sends the agency nothing: staff download a **case file** and hand it over themselves.

**Built, and off,** behind the flag `commerce_terminate`. While it is off every door answers 404 `not_available`.

No account goes to collection by itself, and no number of days is set. The states are drawn in [Merchant account](../diagrams/commerce-account.md).

## Send, and take back

On Admin › Revisions › Approvals › All places, an ended account has **Collection**, which opens everything below under its row (`CollectionPanel.tsx`). Super admins only.

| Action | From | To | Needs |
| --- | --- | --- | --- |
| **Send to collection** | Payment due | In collection | The name of the agency or law firm, and a note |
| **Take back from collection** | In collection | Payment due | A note |
| **Could not be recovered** | In collection | In collection, marked | A note |

All go through `admin-commerce-collection` (`action`: `send`, `take_back` or `not_recovered`). Each one is a row of `commerce_collection_events`, with who and when. The rows are never changed or deleted.

**Paying stays possible.** The owner and the guarantor see the same debt and the same Pay button, plus one line that says it is in collection; a transfer can be recorded too. A payment moves the account on as usual. If that payment is refunded or disputed later, the account goes back to Payment due, not to collection: staff decide again.

## When the money cannot be recovered

The agency or the lawyer says there is no way to get the money. **Mesita does not pay it in the restaurant's place. It tells the guests the truth** (Pato, 2026-12-16, MESITA-7180). A super admin presses **Could not be recovered** and writes why.

- **The guests are told at once,** each with a notice and a push, once: Mesita couldn't recover their money and can't pay it. Their [Refund](../tickets/refund.md) reads Not recovered. A guest already paid, or whose money is on its way, hears nothing.
- **The debt is not forgiven.** The account stays In collection with `not_recovered_at` set; it is a mark, not another state. The owner and the guarantor see the same debt and the same Pay button, and the place cannot open another Merchant account. If the money arrives after all, the account moves on and the guests are paid as usual.
- **Take back from collection undoes it.** Any move out of In collection clears the mark; the history keeps the line.
- **Nothing does it by itself,** and no number of days is set. It is refused while a payment of the debt is under review (`payment_in_review`): that money is already with Mesita.

Whether Mesita may say this to guests, and in which words, is question 35 of [For the lawyer: termination](../credits/for-the-lawyer-termination.md).

**A partial recovery is open.** If an agency recovers only part of the debt, nothing records it today. A transfer must be the whole debt. What to do with a part, and how guests share it, is for Pato and the lawyer (question 27 of [For the lawyer: termination](../credits/for-the-lawyer-termination.md)).

## Planned: 30 days, then Debitura

Said by Pato on 2026-12-26, by voice (MESITA-8052). Not built, and it waits on the lawyer.

- **30 days to pay.** A restaurant whose account ended has 30 days to pay Mesita what its guests hold.
- **Then the claim goes to Debitura,** a collection firm. Debitura collects, pays Mesita, and Mesita pays the guests. Pato calls it selling the claim; whether it is a sale or a collection on commission is a question for the lawyer.
- **The amount goes up** when it goes to Debitura, to cover Debitura's fee and the legal cost. No number is set.
- **The word is compensation,** never debt or loan, in what a restaurant reads: Mesita is not a financial entity. These Docs and the tables still say debt.
- **The place and its Profile stay.** Ending the account stops credits and pays guests back, and removes nothing else.

## Notices

`commerce_account_notices` says who was told about the debt, when and how. It is append-only.

- **By Mesita.** When an account ends owing money, the owner and the guarantor get a notice in the app ([What Mesita sends](../notifications/what-mesita-sends.md)), and each one writes a row. Nobody is told about an end they pressed themselves, so that writes no row.
- **By hand.** **Add a notice** records one staff gave by phone, email or letter: to the owner or the guarantor, the day, and a note. It sends nothing.

## The case file

One web page in one file (HTML), in Spanish or in English. It opens in any browser without Mesita or the internet, and prints on paper or to PDF. `admin-commerce-case-file` builds it on the server each time, for any ended account, from `commerce_case_file` and `_shared/business/case-file.ts`. The same call writes the download in the history, so there is no file without a line that says who took it.

| Part | What it says |
| --- | --- |
| The account | The restaurant, its address, the number of its Merchant account, its state, when it opened and ended, and who ended it |
| The company | Legal name, tax id, who signs and their phone, as the owner wrote them in an older request that still asked. Requests ask nothing since MESITA-7407, so it is empty for newer places. Mesita has not checked them |
| The contract | The whole text as signed, its version and SHA-256, with the signer's email and role, the time, the IP address and the device |
| The guarantor | Legal name, phone, email, the text they signed and the same evidence; or that nobody signed |
| The debt | The total and how it adds up: credit bought, bonuses, credit used, sales reversed, and the number of guests. Then Stripe's fee and the late charge, "Not set" when there is none |
| Notices | Every notice of the list above |
| Payments tried | Who tried, when, how much and how it ended |
| Collection | Each time it was sent, taken back or could not be recovered, with the agency, the note and who |

Times are in UTC.

**What it never says:** a guest's name, phone, email or id; what any one guest is owed; a bank account, a transfer's reference or a card; a Stripe id. The database names each field it gives, so a new column is never in the file by accident. Two things depend on people: a note that staff type is printed as it is, so the form says not to name a guest; and when one guest holds all the credit, the total is what that guest is owed.

Every value is escaped, and the page loads nothing and runs no script.

## The guarantor's page

The person who [signed as guarantor](the-guarantor.md) pays in the Mesita app, at `/me/guarantor`. They get there from their notice, or by opening their own signed link in the app. The page says what the restaurant owes, that they signed for it and when, the card fee and the total, and **Pay**. After paying it says the money is on its way, with the day, and then that nothing is owed. It never says how many guests there are, nor who else tried to pay.

`consumer-guarantor-debt-get` reads it and `consumer-guarantor-debt-start` opens the payment ([Pay the debt](pay-the-debt.md#for-the-guarantor)). Both ask the database whether this signed-in person signed for this account (`commerce_guarantor_account`). The link alone opens nothing: anybody else, and an account that is still open, read 404 `not_found`. The public page of the link on mesita.ai never mentions a debt.

## Codes

`not_available`, `bad_request`, `agency_required`, `note_required` (up to 1,000 characters), `bad_date`, `no_account`, `not_ended`, `not_payment_due`, `not_in_collection`, `already_not_recovered`, `payment_in_review`, `no_guarantor`.

Pinned by `tests/database/commerce_collection.test.sql`, `tests/database/refund_ticket.test.sql` and `_shared/business/commerce-collection.test.ts`.
