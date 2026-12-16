# Taking a commission back

When a coded purchase is refunded or its charge is disputed, the commission comes back. Before it was paid, it shrinks or waits. After it was paid, the referrer owes the difference, and their next payout is that much smaller. No row records a debt: what a person owes is worked out from what was sent to them and what they keep.

## What triggers it

- **Stripe's platform webhook** (`_shared/premier/platform-charge-events.ts`, dispatched by `platform-events.ts`) hears a refund (`charge.refunded`, full or part) and a dispute opened or closed on a coded purchase. After the purchase row is stamped it calls `chargeChanged`, which throws on a failure so Stripe delivers the event again.
- **Mesita's own refunds** (`refundRow` in `_shared/places/place-create-refunds.ts`, for a plan that could not start) go the same way.
- **Every press of Pay** reads the charge of each commission it is about to pay again, so a refund or a dispute whose event was lost is seen before any money moves. **The cron** reads again the commissions that are not final yet or are disputed ([The commission](commission.md)).
- A purchase with no code touches no referral row.

Each of them stores what Stripe says now, so the same event twice, or two out of order, end the same.

## A refund

`taken_back_cents` rises to what the refund takes: the whole commission for a full refund, and 50% of the refunded part, rounded half up, for a part refund (`refundTakeBackCents`). It never goes down, and never above the commission. What the referrer keeps is `commission_cents` less `taken_back_cents`.

- **Before the payout** the commission is simply smaller. With nothing left it reads Void.
- **After the payout** the payout sent more than the referrer keeps. The difference is owed back.

## A dispute

The disputes of the charge are always read from Stripe's list, and an inquiry counts as a dispute.

- **Open.** `disputed_at` is set. A commission not sent yet reads On hold and is not paid. One already sent counts as owed back while the dispute is open.
- **Lost.** The whole commission is taken back, like a full refund.
- **Won.** `disputed_at` is cleared and the commission counts again, with nothing to send by hand: if it had come off a later payout, the next one is that much larger.
- **An event that arrives before Stripe lists the dispute** throws, so Stripe delivers it again.

## What is owed back

`referral_ledger`, one SQL function, counts it per person, currency and Stripe mode:

- **Sent** is the sum of that person's payouts that are being sent or reached the bank.
- **Kept of sent** is what the person keeps of the commissions those payouts paid.
- **Owed back** (`debt_cents`) is sent less kept of sent.
- **The next payout** is what is payable less what is owed back, never below zero.

Example: a payout sent 17000 for two commissions. A refund then takes 2000 from one. 2000 is owed back. The next commission of 5000 becomes payable, and the next payout sends 3000.

- When what is owed back takes all of it, nothing is sent (`nothing_ready`) and the debt stays for the following payout.
- A payout that was returned or canceled sent nothing, so it counts in neither number.
- A debt is never taken from a commission in another currency.

## What needs a person

The nightly money check lists two cases in Admin › Money issues, each with the referrer, the currency and the amount:

- `partner_debt_other_currency`: a referrer owes back in one currency, and everything still to be paid to them is in another.
- `partner_commission_held`: money Mesita owes a referrer that no press of Pay can send, because the difference has no commission left to carry it. It happens when a dispute came off a payout and was then won, with nothing new earned since.
