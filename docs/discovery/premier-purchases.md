# Premier purchases

How a one-time year bought at any of [Premier](premier.md)'s doors becomes days. This is what the doors sell today. With the `premier_subscriptions` flag on (off in production) the two Premier doors stop selling these years and open a yearly subscription instead ([Premier subscriptions](premier-subscriptions.md)), and the add-a-place checkout sells Pro or Max as a subscription too ([Premier at add](premier-at-add.md)). The server decides everything: the client sends only `place_id` and `tier`, never a price or a kind.

## The days

`place_manual_premier`: one row per grant (tier, starts_at, ends_at, source admin · purchase, granted_by, `request_id`, ended_by, `upgraded_at`, `upgrade_request_id`). Rows never overlap and are **never deleted**: an ended row has ends_at = now() (it was running) or ends_at = starts_at (it was queued), and a zero-length row counts only for replay, never for level. `request_id` is unique per place, so a resent press is answered `replayed` and adds nothing. No code writes the `admin` source; its rows stay.

- **`premier_add_days(place, tier, days 1..366, source, by, request_id)`** → `{result: "ok", replayed, ends_at_2x, ends_at_5x}` or `{result: "refused", code}`, under the place's advisory lock. **Stacking**: Max rows run before Pro rows; within a tier rows run in grant order; the queue runs back to back from now. Adding Max over a running Pro never splits the Pro row: it moves in place to after the new Max block and keeps its remaining time.
- Refusal codes, in this order: `tier_invalid` · `days_invalid` · `not_found` · `archived` · `unlisted` (the place is Disabled, state paused) · `downgrade` (source `purchase` only: a bought Pro while Max days are left) · `cap_reached` (more than 731 days would be queued, for every source). A replayed `request_id` is checked first and is never a refusal.
- It sets `mesita.premier_batch` for the call, so the row trigger skips and the level is recomputed once at the end. A level change at a row boundary (Max ends, Pro starts) lands at the next `place_premiers_recompute_due` run (every 5 min).

## Upgrades

Pro to Max is charged the difference for the time left and the end date does not move.

- `premier_upgrade_quote(place, pro_cents, max_cents)` answers the Pro days left (running and queued, free grants included), the unchanged end and (Max − Pro) × days ÷ 365 in cents, rounded half up, never above the full difference per Pro row and never below 50 cents. It refuses Max ≤ Pro.
- `premier_upgrade_apply(place, request_id, paid_days)` turns those Pro rows into Max in place under the place lock, replays on its request id, and refuses `no_pro`, or `quote_stale` when more Pro days are left than were paid for.
- `premier_refill_check` names each purchase's `kind` (`new` · `renew` · `upgrade`), stored on `premier_refill_purchases.kind`; a caller sells an upgrade only by passing `p_upgrade_ok`, which `consumer-premier-refill-start` and `business-premier-start` do only while `genesis_premier_plans` is on (off in production: Max over a running Pro is refused `upgrade_needed`).

## A purchase

One row in `premier_refill_purchases` (unique `stripe_checkout_session_id`, `livemode`, `kind`, `days`, the quoted `amount_cents`): open → expired (nothing charged), or paid → granted · refunded · refund_needed. A purchase keeps the days it stored when it opened; the Checkout charges the stored amount.

- **The checks run before Checkout** (`premier_refill_check`: the refusals `premier_add_days` would answer, replay aside). Pro while Max runs is refused `downgrade` before any purchase row or Stripe call.
- **One open purchase per place, across both plans**. The same guest pressing again for the same plan and price gets their live Checkout url back (`resumed: true`, with the same fields a new start answers: `notice`, `partner_code`, `list_cents`, `discount_cents`); their open Checkout for the other plan or another price is closed, never resumed as this one. While another guest's Checkout is open the start answers 409 `in_progress` and the read marks every plan `available: false` with code `in_progress`. A purchase whose Checkout ended is settled first, and an expired one clears the way. After its own insert each start looks again and steps back before any Stripe call, so two Checkouts never open; a session is written only onto a purchase that is still open.
- **Nothing is granted until Stripe says this purchase's own session is paid**, with the right amount, currency and mode (`_shared/wallet/checkout-session.ts`, shared with the Wallet). Then `premier_refill_settle`, under the purchase's row lock, moves open → paid and writes the days: an `upgrade` through `premier_upgrade_apply`, `new` and `renew` through `premier_add_days` (source `purchase`), each keyed `purchase:<id>`, so a settle run twice grants once.
- **Races.** Upgrade and renewal race in both orders and one is refused and refunded: a renewal settled after an upgrade is refused `downgrade`, an upgrade settled after a renewal `quote_stale`.
- **A refusal at settle** (the place changed while the guest paid) adds nothing: in TEST it is refunded (Idempotency-Key `refill-refund-<purchase id>`) and reads refunded; in live, or when the refund fails, it reads `refund_needed` and Pato refunds it in the Stripe dashboard (there is no admin button for it).
- **Three paths settle**, each through the same settle: the page's read settles the buyer's own open purchases on that place; `cron-premier-sync` sweeps open and paid purchases older than 2 minutes every 5 minutes (and recomputes the level); and `webhook-stripe-platform-event`, Stripe's webhook for Mesita's own account, settles a paid session and stamps a refund or dispute. That webhook answers 503 `not_configured` while its signing secret is empty; the read and the cron settle everything then.
- When the place already runs at or above the pack's tier, the start reply says "This place already has \<plan>; your Upgrade keeps \<plan> until \<date>" (`refillNotice`) (a Max pack queues after the Max days queued, a Pro pack after every queued day).

## The guest's Edge Functions

| EF | Body | Success reply | Codes |
| --- | --- | --- | --- |
| `consumer-premier-refill-start` | `{place_id, tier: 1 or 2, return_url, partner_code?}` | `{ok: true, url, notice?, resumed?}` | HTTP 200 `{ok: false, code}`: not_found (the place) · code_not_found · expired · own_code · partner_codes_off · below_minimum (the partner code, [Referrals](../referrals/README.md)) · archived · unlisted · cap_reached · downgrade · upgrade_needed; 403 owner_only; 409 in_progress; 503 stripe_unavailable · partner_code_unavailable · prices_unavailable; 400 place_invalid · tier_invalid · return_url_invalid |
| `consumer-premier-refill-get` | `{place_id, session_id?}` | `{ok: true, level, signed_in, owner, plans, no_refund, refill: [{tier, starts_at, ends_at, source}], subscription: null, packs: [{tier, days, price_cents, currency, kind?, ends_at?, available, code?, notice?}], purchase?: {status, line, tier, ends_at}}`; `subscription` is always null | 404 not_found |

The guest's line per status: open "Waiting for payment" · expired "Checkout expired, nothing charged" · paid "Paid — days are being added" · granted "Added: \<plan> until \<date>" · refunded "Refunded" · refund_needed "Paid — we will refund you".

## Stripe

Premier's Stripe mode is `STRIPE_MODE`: test unless it is `live` and `STRIPE_ALLOW_LIVE` is true. Each Upgrade (refill) line is inline `product_data`. Stripe does keep catalog Products and Prices for the other checkouts: Admin › Pricing's save creates them, and the subscription and add-a-place Checkouts read the stored Price ([Stripe catalog](stripe-catalog.md)). Checkout's line names the plan and what it gives, never the multiplier: "Upgrade · Mesita Pro · Shows up higher · US$100 for one year · \<place>", "Renewal · … for one more year", "Upgrade · Mesita Pro to Mesita Max · Shows up highest · \<amount> until \<date>". The guest's Stripe customer lives in `consumer_stripe_customers` (one per guest per mode). `discovery_config` holds no Premier prices; a stored `premier` key is ignored.
