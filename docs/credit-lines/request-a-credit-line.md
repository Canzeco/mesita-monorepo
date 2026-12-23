# Request a balance limit

The owner asks Mesita for a [balance limit](README.md) from Business › Payments: they pick a size and press **Request**. There is no questionnaire and no second acceptance later; sending accepts the balance limit terms shown with it. The request waits for Mesita ([Approvals](staff-decision.md)) and goes live by itself.

## Who and when

- The owner, or Mesita staff. An editor reads that the owner can ask.
- The Commerce account must be accepted at the current version (`needs_contract`). Stripe is not needed: the request can come before or after it.
- One at a time per Commerce account, Stripe mode and kind: a request waiting for Mesita (`pending_exists`), or an approved limit waiting for Stripe (`approved_waiting`). **Withdraw** (`business-credit-line-withdraw`, behind a confirm) takes back a request Mesita has not decided.

## The kind

The body may name a `kind`: `standard`, a balance limit, or `special`, Future Sales capacity ([Two capacities](README.md#two-capacities)). With none it is standard, so the page's request is what it always was. Each kind is its own pipeline:

- Its own waiting request. A standard and a special request may wait side by side.
- Its own sizes, counted above that kind's live total.
- Its own terms: `balance-2026-12` for standard, `special-2026-12` for special. The special text is a placeholder until a lawyer writes it.

A `request_id` already stored under the other kind is `kind_mismatch`. Withdraw and the read stamp take the same `kind` and refuse a row of the other one the same way. The month's requests are one count for both kinds.

A special request needs the flag `special_vouchers`. Off, the door answers 404 `not_available` right after the body parses, before anything is read or written; a standard request never reads the flag. No screen sends a special request yet.

## The sizes

The catalog is US$1,000, US$10,000 and US$100,000 (`CREDIT_LINE_CATALOG_USD_CENTS`, in code; shown on Admin › Pricing). A size is the **new total**, never an amount to add.

- With no limit yet: US$1,000 or US$10,000.
- With US$1,000 live: US$10,000. **US$100,000 opens only once the limit is US$10,000** (`size_locked`, with `needs_usd_cents`).
- A size at or below the live limit is refused (`limit_not_higher`): a limit only grows.

One function decides it, `sizeOpening`. The catalog from `business-payments-get` marks each size open or closed with a code, and the console writes the sentence in the owner's language. The live limit stays as it is while Mesita reviews a higher one, and if Mesita rejects it.

## What a request stores

One `pending` row in `place_credit_lines`: the new total (`usd_cents`), the limit it starts from (`raises_from_usd_cents`, 0 for the first), the currency, the voucher fee of the day, the terms version and its hash, and the acceptance: who sent it, when, the IP address and the browser (`request_ip`, `request_user_agent`). The trigger `place_credit_lines_guard` refuses any later change to them.

`local_cents`, the rate and its date are an **estimate** until the limit goes live. `local_cents` is the increase alone, so the live rows add up to the total.

The body names the place, a `request_id`, the size and the `terms_version` shown. A retry with the same `request_id` answers the stored request; the same id with another amount is `request_id_conflict`.

## Going live

`putApprovedLimitLive` (`_shared/business/credit-line-go-live.ts`) runs at the three moments something may have just become true: right after an approval, when Stripe's webhook says the account takes payments, and when the Payments page is read. With the limit approved, Stripe ready, the terms accepted by the current owner and the currency unchanged, it fixes the day's rate and `local_cents`, stamps `accepted_at`, and the limit is live. The acceptance on record is the request's, never whoever opened the page. When something is missing or the day has no rate, it waits and tries again at the next of those moments. Going live also stores Pay Bill on, and a place's first limit stores the Small voucher on and leaves Big off ([Turning offers on](../offers/turning-offers-on.md#the-switches)).

Each kind goes live by itself. After a decision only the decided kind is tried; Stripe's webhook and the page read try both. A special line going live stores Pay Bill on and never a voucher switch.

**Only the increase is converted.** A place that went from US$1,000 to US$10,000 gets the US$9,000 at the rate of the day the higher limit goes live; the first US$1,000 keeps the rate it got. The amount never changes after.

## Exchange rates

`_shared/business/fx.ts` reads the European Central Bank's reference rates and stores each in `fx_daily_rates`, once per date, never edited. It never guesses: a failed fetch is `fx_unavailable`, a rate more than five days old is `fx_stale`, an implausible rate is refused. A currency the bank does not publish answers `currency_unsupported`. A place that sells in US dollars has no conversion.

## How many requests

At most a monthly number per place, set in Admin › Limits (`credit_requests_per_place_month`), over a rolling 30 days. Past it the door answers `request_limit` with `retry_at`. Only a stored request spends a slot: when nothing is stored the slot goes back.

## States

In the table a row is `pending`, `approved`, `rejected` or `withdrawn`. Screens read six states: Waiting (`pending`), Approved (waiting for Stripe, `accepted_at` empty), Live, Rejected, Withdrawn and Ended (its Commerce account ended, `ended_at` set).

## Refusals

| Code | Status | Meaning |
| --- | --- | --- |
| `not_owner` | 403 | An editor cannot send |
| `needs_contract` | 409 | The terms are not accepted at the current version |
| `amount_not_in_catalog` | 400 | Not a catalog size |
| `size_locked` | 409 | US$100,000 before US$10,000 |
| `limit_not_higher` | 409 | The limit is already that high |
| `currency_unsupported` | 409 | No rate for the currency |
| `pending_exists` | 409 | A request already waits |
| `approved_waiting` | 409 | An approved limit waits for Stripe |
| `terms_changed` | 409 | The terms changed while the page was open |
| `fx_unavailable`, `fx_stale` | 503 | The rate cannot be read |
| `request_id_conflict` | 409 | Same id, another amount |
| `kind_mismatch` | 409 | The row is of the other kind; answers its `kind` |
| `not_available` | 404 | A special request while `special_vouchers` is off |
| `request_limit` | 429 | The month's requests are used |
