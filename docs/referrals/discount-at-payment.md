# The discount at payment

Three Edge Functions start a payment a place makes to Mesita, and each takes an optional `partner_code`. Each checks the code again on the server, takes 10% off what it priced, and stores the code, the list amount and the discount on the purchase row. With no code sent, amounts and rows are exactly as if the program did not exist. The shared logic is `partnerCodeForStart`, `partnerPrice` and `discountedLines` in `_shared/partners/code.ts`.

## The three starts

- `consumer-place-create-start`: adding a place from the phone app (`_shared/places/place-create-payment.ts`). It takes a code only with Premier (plan 1), whether or not `premier_subscriptions` is on; a code with plan 0 is refused `code_needs_premier` before it is checked, and the 10% comes off the Premier part only (MESITA-6697). The place does not exist yet, so only the payer can be the code's referrer.
- `consumer-premier-refill-start`: a Premier pack from the phone's Upgrade page (`_shared/premier/refill-checkout.ts`).
- `business-premier-start`: a Premier pack from the Business Console's Premier page (same file).

With `premier_subscriptions` on, the two Premier starts sell a yearly subscription to a place that already exists, and they refuse any sent code with `partner_codes_off` (`_shared/premier/subscription-checkout.ts`; [Premier at add](../premier/at-add.md)). Two other doors never take a code: the anonymous web add (`consumer-place-create-anonymous-start`, which answers `sign_in`) and the Business Console's Add and claim (`business-place-create`, which never sends one).

## What a start does with a code

- **It checks again.** Whatever the screen said, the start runs the same check. A refused code stops the start with its own word (`not_found`, `expired`; `code_first_only` on a Premier start for a place that already paid for Premier, MESITA-6698) and opens no row and no Checkout. A refused code never falls back to the full price, because the screen showed a discounted total. The Premier starts answer an unknown code `code_not_found`, so it never reads as the place's own `not_found`.
- **Codes off.** A code sent while `genesis_partners` is off is refused `partner_codes_off`: "Referral codes aren't available right now. Remove the code to pay the full price".
- **Failures.** If the check cannot run, the start answers 503 `partner_code_unavailable`. A discounted total under Stripe's minimum answers `below_minimum`.
- **The saved code.** When the payer of a Premier start is the place's live owner and sends no code, the start uses the place's saved code and checks it the same way. A saved code that no longer checks ok is skipped, and the start charges the list price, which is what a screen that sent no code showed. A valid code the owner sends is saved for the place ([The saved code](saved-code.md)).

## The amount

The discount is 10% of what the server priced, rounded half up to the cent: the Premier part of an add (never the place's US$1), the Premier year, the upgrade difference or the renewal. A list of 49315 takes 4932 off and charges 44383.

- **One-time Checkout.** A Premier start's discount is spread over its line items (`discountedLines`) so they add up to the charge exactly. An add puts the whole discount on the Premier line and leaves the place line at list. No Stripe coupon is used. An add-a-place line whose amount differs from the stored Price charges its own amount on the "Mesita Standard" Product instead ([The Stripe catalog](../pricing/stripe-catalog.md)).
- **Subscription add** (Pro or Max with `premier_subscriptions` on). The lines stay at list. One Stripe coupon made for that row alone (`duration: once`, key `place-create-coupon-<row id>`) takes the discount off the first invoice, so the yearly price renews in full.
- Either way the Checkout Session carries the code in its metadata.

## The row

`place_creation_payments` and `premier_refill_purchases` store `partner_code`, `list_amount_cents` and `discount_cents` (default 0). A database CHECK holds `amount_cents = list_amount_cents - discount_cents` when a code is set, and allows no discount without a code.

- **Open sessions.** An open place-creation row with a different code (or none) is closed and a fresh one opens. A place holds one open Premier purchase at a time. An open Checkout is resumed only when its plan, price and stored code equal this start's, and a resumed start answers the same `partner_code`, `list_cents` and `discount_cents` as a new one.
- **Settling.** A paid session whose amount, list less discount, or code does not match its row is never settled. A refund of a plan that could not start refunds what was paid, the discounted amount.
- **The commission.** A settled row that carries a code owes its referrer a commission ([The commission](commission.md)).
