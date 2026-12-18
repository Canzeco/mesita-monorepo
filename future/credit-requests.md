# Credit requests

**A place asks Mesita for more credit than the US$10,000 its Commerce agreement brings.** Built, switched off.

## What it is

Every place that signs the Commerce agreement gets one credit line of US$10,000 ([what the signature brings](../docs/credit-lines/sign-the-commerce-agreement.md#what-the-signature-brings)). That is the most credit its guests may hold there at once. A place that fills it stops selling vouchers until guests spend. A credit request is how it would ask for a bigger limit.

## How it works for each person

- **The owner** picks a size on Commerce › Setup, answers a short questionnaire about the business and presses Send request. Later they read Mesita's answer there and by email, and accept the amount with one click.
- **Mesita** reads the answers and the place's record on Admin › Credit lines, and approves or rejects by hand, with a note.
- **The guest** sees nothing, except that the place has more credit to sell.

## What exists

All of it, in code: the request, the questionnaire, the decision, the email, the acceptance and the exchange rate. The mechanics are in [Request a credit line](../docs/credit-lines/request-a-credit-line.md), [Staff decide a request](../docs/credit-lines/staff-decision.md) and [Accept a credit line](../docs/credit-lines/accept-a-credit-line.md).

The flag `credit_requests` is off. While it is off the door refuses with `requests_closed` and no screen offers a request.

## What is missing

- **The sizes.** The list is US$1,000, US$10,000 and US$100,000, each opened by the one before. It was made when a place started at zero. US$1,000 makes no sense now. **Suggestion:** offer sizes above US$10,000 only, with one between US$10,000 and US$100,000.
- **The guarantor.** A bigger line is a bigger debt if a restaurant closes. The [guarantor](../docs/credit-lines/the-guarantor.md) is built and waits for the lawyer's text.

## Why it waits

Pato chose one contract that comes with US$10,000 (2026-12-17): one signature, one person responsible, nothing to ask for. No place is near that limit. Until one is, Mesita can grant more by hand on Admin › Credit lines, with no new code.

## How to bring it

1. Choose the sizes and change the catalog in `_shared/business/credit-lines.ts`.
2. Turn `credit_requests` on with a migration on `app_config.feature_flags`.
3. Take the "switched off" notes out of the Docs above and delete this file.

## Open questions

- Should a second line need a guarantor even if the first does not?
- Does a place that has filled US$10,000 get an invitation to ask, or does it have to find the button?
