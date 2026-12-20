# The saved code

A place keeps the referral code its owner used for Premier, so the owner types it once and every later Premier pack gets the discount. Like every code it sits behind `genesis_partners`; with the flag off nothing below is read or written. It applies only to Premier packs: adding a place takes a typed code but no saved one (the place does not exist yet), and a yearly subscription for an existing place takes no code at all.

## Where it lives

`place_partner_codes` holds one row per place: `place_id`, `code`, `saved_at`. The code is a plain copy of `partner_codes.code`, not a foreign key. Only `_shared/partners/saved-code.ts` writes the table (the one-writer guard in `_shared/guards/write-surface.test.ts` enforces it), and client roles have no access.

## How it is saved

The first code that checks valid for the place's owner is saved, and a later valid one replaces it. There are two ways in:

- `business-partner-code-check` with `save: true`. The Business Console's field sends it on every check, and the answer adds `saved`.
- A Premier start sent a valid code by the place's live owner. So the phone's Upgrade page saves a code too.

Only an owner, or a super-admin in the Business Console, may save; an editor gets 403 `owner_only`. A refused code is never saved. An owner may save their own code; it takes the discount but earns nothing when the owner who pays is its referrer ([The deal](deal.md)). A saved code applies only to the place's first Premier purchase, and a later start skips it.

## How it is used

When the payer of `consumer-premier-refill-start` or `business-premier-start` is the place's live owner and sends no code, the start uses the saved one and checks it exactly like a typed code ([The discount at payment](discount-at-payment.md)).

- A saved code that expired, was turned off, or became the owner's own is skipped, and the start charges the list price. That is what a screen that sent no code showed.
- A screen that shows the saved code's discount sends the code itself. If that sent code is refused, the start stops; it never charges the full price behind a "20% off".
- So an owner is never stuck on a screen with no Remove button.
- A guest paying Premier for a place they do not own never gets the saved code and never saves one.

## What the reads say

`business-premier-get` (for an owner or a super-admin) and `consumer-premier-refill-get` (for the live owner) answer `saved_code`: `{ code, status, discount_percent? }`, with the check run now (`ok`, `not_found`, `expired`, `own_code`), or null. A failed read answers null; the start reads the code again on its own.

## Remove

`business-partner-code-check` with `{ place_id, remove: true }` deletes the row (owner only). It stops future discounts only: each past purchase keeps its own `partner_code`, list amount and discount.

## On the screens

- **Business Console › Premier** shows the saved code as a strip above the plans: the code, a green "20% off" box, **Change** and **Remove** ([Business Premier](../business-app/premier.md)). Pro and Max say "20% off with your saved code" and show the discounted price. A saved code that stopped working says why in the strip and keeps the buttons off until it is changed or removed.
- **The phone's Upgrade page** starts its code field with the saved code while it checks ok (a dead one is not shown, and the start skips it). The field checks it as typed, and its line adds "Saved for this place". A cleared field keeps Pay off, since the server would apply the saved code anyway ([The Upgrade page](../premier/upgrade-page.md)).
- **The phone's Business side** draws no code, saved or typed: it never sells Premier.
