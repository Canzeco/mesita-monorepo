# Request a credit line

> **Switched off** (MESITA-7239, the flag `credit_requests`). The Commerce agreement brings a place's credit ([Sign the Commerce agreement](sign-the-commerce-agreement.md#what-the-signature-brings)), so no place can send a request: the door answers 409 `requests_closed` and no screen offers one. What follows is built and works as written when the flag is on ([the plan](../../future/credit-requests.md)).

A place asks Mesita for a credit line from Business › Commerce: it picks a size, answers a short questionnaire about the business, reads the terms and presses **Send request**. A request carries no signature: the Commerce agreement is the place's one signature ([Sign the Commerce agreement](sign-the-commerce-agreement.md)); it is signed first. The request is stored as a `pending` line that Mesita staff then approve or reject ([Staff decide a request](staff-decision.md)); an approved line is live only once the owner accepts it ([Accept a credit line](accept-a-credit-line.md)). This file is the place's side of the request: who may ask, what they may ask for, what it stores, and every refusal.

## The line

A credit line is the most credit, at face value, a place may owe its guests through that line. Lines live in `place_credit_lines`. A line's state is one of `pending`, `to_accept` (approved, waiting for the owner), `live` (approved, accepted and not ended), `rejected`, `withdrawn` or `ended`; in the table a line waiting for the owner is `approved` with `accepted_at` null, and an ended line is `approved` with `ended_at` set. How much of a line is used is read from the ledger, never stored ([Capacity](capacity.md)).

The shared code is `_shared/business/credit-lines.ts` (shapes, catalog sizes, error table, the writes), `credit-lines-catalog.ts` (catalog preview, fee, terms, size rule), `credit-lines-parse.ts` (the request and accept bodies), `credit-lines-views.ts` (each line as the screens read it), `credit-line-request.ts` (the decision) and `credit-line-send.ts` (the wiring). The door is `business-credit-line-request`; the console reads the catalog and questions from `business-payments-get`.

## Who and when

- The owner, or Mesita staff, from the Credit line row on Commerce › Account, once the place is onboarded.
- Stripe must charge (`stripe_not_charging`) and the Commerce agreement must be signed at the current version (`needs_contract`, [Sign the Commerce agreement](sign-the-commerce-agreement.md)). A missing [guarantor](the-guarantor.md) does not stop a request; it stops the approval. Both come from the one onboarding state (`onboarding-state.ts`), read fresh.
- One request at a time per Commerce account per Stripe mode: a pending request (`pending_exists`), or an approved line the owner has not accepted yet (`accept_pending`). A pending request changes only by **Withdraw** (`business-credit-line-withdraw`, behind a confirm) and a new request.

## Sizes, in order

- The catalog is US$1,000, US$10,000 and US$100,000, nothing else (`CREDIT_LINE_CATALOG_USD_CENTS`). Admin › Prices shows the sizes; they are set in code. Any other amount answers 400 `amount_not_in_catalog` ("Pick US$1,000, US$10,000 or US$100,000").
- A place asks for US$1,000 first, in each [Commerce account](commerce-accounts.md): a new account starts the ladder again. US$10,000 opens once the account holds a US$1,000 line from the catalog that Mesita approved and the owner accepted, and US$100,000 once it holds such a US$10,000 one. An approved line the owner never accepted opens nothing. One function decides it, `sizeOpening`; the door refuses a closed size with 409 `size_locked` and `needs_usd_cents`.
- The US$10,000 line that came with the Commerce agreement counts as holding US$10,000.
- An ended line of the same account still counts as held, on purpose: a place that once held a size has shown it can carry it. A carried-over (`legacy`) or granted (`manual`) line opens nothing. Several lines of one size are allowed. Lines of another size signed earlier stay as they are.
- The catalog marks each option open or closed for the place, with a `closed_code`: `needs_smaller` (the size below must be approved first) or `lines_unread` (the place's lines could not be read; only the first size stays open). The console writes the sentence in the owner's language from the code; the server's English `closed_reason` is for the wire only.

## The questionnaire

There is no external KYC provider. Each request carries answers to a short questionnaire defined in one module, `_shared/business/credit-questionnaire.ts`: legal name, RFC, years in operation, number of locations, monthly sales (ranges in the place's currency), average bill, whether it issues CFDI invoices, the signer's name and role, a contact phone, and what the line is for.

- The dialog draws whatever questions the server sends, pre-filled from the place's last answers.
- The owner reads questions, hints and refusals in the console's language (en or es-MX, the body's `lang`).
- A missing or bad answer is 400 `bad_questionnaire` naming the question.
- Answers are stored on the line (`place_credit_lines.questionnaire`) by question key, with the English label and the English reading of each answer, so staff read the same words whatever the owner's language. They are frozen with the line.

## Sending a request

The dialog shows the amount, its value in the place's currency at today's ECB rate (a preview: the amount is fixed when the owner accepts the approved line), Mesita's fee on vouchers (5%, [Mesita's fee](../pricing/mesitas-fee.md)), the full credit line terms, and "Sending as (owner)".

- The credit line terms live in `credit_terms`; the current version is `CREDIT_TERMS_VERSION`, `credit-2026-12-2` (clause 4: credit removed repays the oldest line first). The request names the version it showed; any other version answers 409 `terms_changed` with the current one, and the dialog reopens the terms. The owner accepts the terms with the amount, at acceptance.
- A place sends at most a monthly number of requests, set in Admin › Etcetera (`credit_requests_per_place_month`), over a rolling 30 days. Past it the door answers 429 `request_limit` with `retry_at`, and the sentence names the day a slot frees (server `requestLimitSentence`; console catalog keys `credit.requestLimit` and `credit.requestLimitSoon`).
- A request spends a slot only when its line is stored. The door takes the slot before the insert, and when nothing is stored (`pending_exists`, a lost race on the same `request_id`, a failed write) it gives the slot back with `limitGiveBack` (`_shared/core/limits.ts`). When in doubt the error leans toward one extra request, never one lost.
- A retry with the same `request_id` replays the stored request, before any onboarding read. The same id with different content is `request_id_conflict`.

## What a request stores

The request stores, and the trigger `place_credit_lines_guard` refuses any later change to: the size (`usd_cents`), the currency, the fee terms of the day (`fee_min_bps`, `fee_max_bps`, `fee_bps`, today all 500; a line that recorded other numbers keeps them and nothing reads them: the voucher fee is 5% everywhere), who sent it (`signed_by`, `signed_by_email`, `signed_at`, the names kept from when sending was signing) and the questionnaire.

It also stores the preview it was sent at: `fx_rate`, `fx_date`, `fx_source` (`ecb`, or `identity` for a place that sells in US dollars), `local_cents`, `terms_version` and `text_sha256`. Those are replaced once, when the owner accepts the approved line, by the rate and the terms of that day, and never change after ([Accept a credit line](accept-a-credit-line.md)). Approval edits none of them. More credit means a new line at the rate of its own acceptance day.

## Exchange rates

`_shared/business/fx.ts` reads ECB reference rates and stores each in `fx_daily_rates`, once per ECB date, never edited. It never guesses: a failed fetch is 503 `fx_unavailable`, a rate more than five days old is 503 `fx_stale`, and an implausible rate is refused. A request names the rate date it showed (`fx_date`); when the day's rate has moved on it answers `rate_changed` ("The rate changed to …. Review and send again"). A currency the ECB does not publish answers `currency_unsupported` ("Credit lines aren't available in (currency) yet"). There is no configured rate: Admin › Settings › Prices shows the day's ECB rates read-only.

## Refusals

| Code | Status | Meaning |
| --- | --- | --- |
| `stripe_not_charging` | 409 | Stripe does not charge in this mode yet |
| `requests_closed` | 409 | Requests are switched off (`credit_requests`) |
| `needs_contract` | 409 | Commerce agreement not signed at the current version, in the open Commerce account |
| `amount_not_in_catalog` | 400 | Not a catalog size |
| `size_locked` | 409 | The size below is not approved yet (`needs_usd_cents`) |
| `pending_exists` | 409 | A request is already pending |
| `accept_pending` | 409 | An approved line waits for the owner to accept it (`line_id`) |
| `not_owner` | 403 | An editor cannot send |
| `currency_unsupported` | 409 | No ECB rate for the currency |
| `fx_unavailable`, `fx_stale` | 503 | The rate cannot be read; retryable |
| `rate_changed`, `terms_changed` | 409 | The dialog is out of date; retryable |
| `request_id_conflict` | 409 | Same id, different request |
| `bad_questionnaire` | 400 | An answer is missing or bad (`field`, `reason`) |
| `request_limit` | 429 | Monthly requests used (`retry_at`) |
