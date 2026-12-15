# Taking a commission back

When a coded purchase is refunded or disputed, its commission comes back. A commission not yet sent is voided. One already sent is reversed on Stripe, and whatever Stripe will not reverse becomes a debt that the referrer's next commissions pay off. The code is `takeBackCommission` in `_shared/partners/commission.ts`.

## What triggers it

- **Stripe's platform webhook** (`_shared/premier/platform-charge-events.ts`, dispatched by `platform-events.ts`) hears `charge.refunded` (full or part) and `charge.dispute.created` on a coded purchase. After the purchase row is stamped, it calls `takeBackCommission`.
- **Mesita's own refunds** (`refundRow` in `_shared/places/place-create-refunds.ts`, for a plan that could not start) go the same way.
- A purchase with no code touches no referral row.

## The steps

- **Not yet sent.** A `pending` commission becomes `void` and is never sent.
- **Already transferred.** The amount to take back (`taken_back_cents`) is the whole commission for a full refund or a dispute, and 50% of the refunded part, rounded half up, for a part refund. The transfer's `amount_reversed` is read from Stripe first, then a transfer reversal is made for the rest (`reversed_cents`).
- **Recorded first.** The amount due back is written to the row before its lease is asked for. So a refund or dispute that finds the row busy still leaves its claim on the row: the cron finishes it, and a `pending` row carrying a take-back reads `void` and is never sent.
- **A part refund** leaves the row `transferred`, with its taken-back amount.

## When Stripe refuses

- **Owed back.** What Stripe refuses for lack of balance, or what was never transferred, is recorded as `owed_back_cents`. A fully taken-back row reads `reversed` or `owed_back`, with `reversed_at` written once, when it first settles.
- **Only balance refusals count.** Only Stripe's balance codes make a debt (`balance_insufficient`, `insufficient_funds`; `BALANCE_REFUSAL_CODES`). Any other answer is never the referrer's debt. A 4xx with another code (a request Stripe will not take) is logged at error level as `reversal_rejected` with its code. That, a 5xx, a 429 or a network failure leaves the take-back unsettled, and the cron retries it on every pass.
- **How old it is.** The row keeps `take_back_open_since`, set by a trigger once when a take-back opens on a `transferred`, `reversed` or `owed_back` row, kept through every retry, and cleared when it settles. The age is read from it, never from `updated_at`, which every 5-minute retry rewrites.
- **Stuck.** A take-back unsettled for more than 24 hours is listed by the nightly money check in Admin › Money issues (`partner_take_back_stuck`: the referrer, the code, the currency, the cents still due back and the transfer) for Pato to read Stripe's answer. It leaves the list once it settles.

## Netting a debt

Before the next commission's transfer, `sendCommission` takes what the referrer owes, in the same currency, off it through the SQL function `partner_commission_net`. The debt row's `recovered_cents` rises, and the new row's `netted_cents` and `netted_from` say where the money went. `partner_commission_unnet` undoes a netting whose transfer then failed.

- A negative amount is never transferred. A commission the debt uses up reads `transferred` with no transfer.
- Both SQL functions run only as `service_role`, and a CHECK keeps taken back, reversed, owed and recovered consistent.
- A debt is never netted against a commission in another currency. When all of a referrer's later commissions are in another currency, the nightly money check lists the debt in Admin › Money issues (`partner_debt_other_currency`).

## A won dispute

`charge.dispute.closed` with the dispute won logs one line for Pato and sends nothing again. It reaches Mesita only once that event is on the platform endpoint's Stripe subscription.
