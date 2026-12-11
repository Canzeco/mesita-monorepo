# One-time purchases

A one-time year is what every Premier door sells today: one Stripe Checkout payment on Mesita's own account, in US dollars, card only, for 365 days of Premier (US$120; Max is retired and no door sells it: a start for tier 2 answers 400 `tier_retired`, MESITA-6696). Nothing renews, no invoice is made, no card is saved. The paid days land in `place_manual_premier`, and the place's level follows them. The server decides everything; the client sends only `place_id`, `tier` and `return_url`, never a price or a kind. With `premier_subscriptions` on, the two Premier doors stop selling these years and open a subscription instead ([Premier subscriptions](subscriptions.md)).

## The days

`place_manual_premier` holds one row per grant: tier, `starts_at`, `ends_at`, source (`purchase`, or `admin` for old rows no code writes any more), `granted_by`, `request_id`, `ended_by`, `upgraded_at`, `upgrade_request_id`. Rows never overlap and are **never deleted**: an ended row gets `ends_at` = now() if it was running, or `ends_at` = `starts_at` if it was queued, and a zero-length row counts only for replay, never for the level.

- **`premier_add_days(place, tier, days 1..366, source, by, request_id)`** answers `{result: "ok", replayed, ends_at_2x, ends_at_5x}` or `{result: "refused", code}`, under the place's advisory lock. `request_id` is unique per place, so a resent press answers `replayed` and adds nothing.
- **Stacking.** Max rows run before Pro rows; within a tier, rows run in grant order; the queue runs back to back from now. Max added over a running Pro never splits the Pro row: the Pro row moves to after the new Max block and keeps its remaining time.
- **Refusals**, checked in this order after the replay check: `tier_invalid` · `days_invalid` · `not_found` · `archived` · `unlisted` (the place is Disabled) · `downgrade` (a bought Pro while Max days are left) · `cap_reached` (more than 731 days would be queued: a running year and one renewal).
- The call sets `mesita.premier_batch`, so the row trigger skips and the level is recomputed once at the end. A level change at a row boundary (Max ends, Pro starts) lands at the next `place_premiers_recompute_due` run, within 5 minutes.

## Kinds of purchase

With both flags off a door sells only a **new** year at the full price, of Premier. With `genesis_premier_plans` on, `premier_refill_check` names three kinds from the place's days, stored on `premier_refill_purchases.kind`:

- **new**: a year of Premier at the full price.
- **renew**: a year of the same plan at the full price, queued behind the running one.
- **upgrade** (unreachable since Max is retired): Pro to Max for the difference on the Pro days left, at today's prices; the end date does not move. Upgrades only go up: Pro while Max runs or is queued is refused `downgrade`.

A caller sells an upgrade only by passing `p_upgrade_ok`, which `consumer-premier-refill-start` and `business-premier-start` do only while `genesis_premier_plans` is on.

**The upgrade price.** `premier_upgrade_quote(place, pro_cents, max_cents)` answers the Pro days left (running and queued, free grants included), the unchanged end, and (Max − Pro) × days ÷ 365 in cents, rounded half up, never above the full difference per Pro row and never below 50 cents. It refuses Max ≤ Pro. `premier_upgrade_apply(place, request_id, paid_days)` turns those Pro rows into Max in place under the place lock, replays on its request id, and refuses `no_pro`, or `quote_stale` when more Pro days are left than were paid for.

## A purchase

One row in `premier_refill_purchases` (unique `stripe_checkout_session_id`, `livemode`, `kind`, `days`, the quoted `amount_cents`, and the partner code with its list amount and discount). Its states: open → expired (nothing charged), or paid → granted · refunded · refund_needed; a dispute stamps `disputed`. A purchase keeps the days and amount it stored when it opened.

1. **Checks before Checkout.** `premier_refill_check` runs the refusals `premier_add_days` would answer. Then the owner rule: while the place has a live owner only that owner may buy (403 `owner_only`), read right before the first write. Then the referral code, then the prices (strict), all before any row or Stripe call.
2. **One open purchase per place, across both plans** (with `genesis_premier_plans` on). The same guest pressing again for the same plan and price gets their live Checkout back (`resumed: true`, with the fields a new start answers). Their open Checkout for another plan or price is closed, never resumed as this one. While another guest's Checkout is open the start answers 409 `in_progress`, and the read marks every plan `available: false` with that code. An ended Checkout is settled first, and an expired one clears the way. After its own insert each start looks again and steps back before any Stripe call, so two Checkouts never open.
3. **Nothing is granted until Stripe says this purchase's own session is paid**, with the right amount, currency and mode (`_shared/wallet/checkout-session.ts`). Then `premier_refill_settle`, under the purchase's row lock, moves open → paid and writes the days: an upgrade through `premier_upgrade_apply`, new and renew through `premier_add_days` (source `purchase`), each keyed `purchase:<id>`, so a settle run twice grants once.
4. **A refusal at settle** (the place changed while the guest paid) adds nothing. In test mode it is refunded (Idempotency-Key `refill-refund-<purchase id>`) and reads refunded. In live mode, or when the refund fails, it reads `refund_needed` and Pato refunds it in the Stripe dashboard; there is no admin button for it.
5. **Races.** An upgrade and a renewal can race in either order; one is refused and refunded. A renewal settled after an upgrade is refused `downgrade`; an upgrade settled after a renewal is refused `quote_stale`.

**Three paths settle**, all through the same settle: the page's read settles the buyer's own open purchases on that place; `cron-premier-sync` sweeps open and paid purchases older than 2 minutes every 5 minutes and recomputes the level; and `webhook-stripe-platform-event` (Stripe's webhook for Mesita's own account, `_shared/premier/platform-events.ts`) settles a paid session. While the webhook's signing secret is empty it answers 503 `not_configured`, and the read and the cron settle everything.

**A refund or dispute made in Stripe** stamps the purchase `refunded` (a full refund only) or `disputed`. The days it granted stay. A purchase paid with a referral code takes its commission back ([Referrals](../referrals/README.md)).

When the place already runs at or above the pack's tier, the start answers a notice: "This place already has \<plan>; your Upgrade keeps \<plan> until \<date>" (`refillNotice`). A Max pack queues after the Max days queued, a Pro pack after every queued day.

## The guest's Edge Functions

| EF | Body | Success | Refusals |
|---|---|---|---|
| `consumer-premier-refill-start` | `{place_id, tier: 1 or 2, return_url, partner_code?}` | `{ok: true, url, notice?, resumed?}` | HTTP 200 `{ok: false, code}`: `not_found` · `code_not_found` · `expired` · `code_first_only` (the place already paid for Premier, MESITA-6698) · `partner_codes_off` · `below_minimum` (the referral code) · `archived` · `unlisted` · `cap_reached` · `downgrade` · `upgrade_needed`; 403 `owner_only`; 409 `in_progress`; 503 `stripe_unavailable` · `partner_code_unavailable` · `prices_unavailable`; 400 `place_invalid` · `tier_invalid` · `return_url_invalid` |
| `consumer-premier-refill-get` | `{place_id, session_id?}` | `{ok: true, level, signed_in, owner, plans, no_refund, refill: [{tier, starts_at, ends_at, source}], subscription: null, packs: [{tier, days, price_cents, currency, kind?, ends_at?, available, code?, notice?}], purchase?: {status, line, tier, ends_at}}` | 404 `not_found` |

`subscription` in the read is always null; the subscription views are elsewhere ([Subscription views](subscription-views.md)). When the place's live owner pays and sends no code, the place's saved referral code is applied and checked again; a valid code the owner sends is saved for the place ([Referrals](../referrals/README.md)).

The guest's line per status: open "Waiting for payment" · expired "Checkout expired, nothing charged" · paid "Paid — the Upgrade is being added" · granted "Added: \<plan> until \<date>" · refunded "Refunded" · refund_needed "Paid — we will refund you" · disputed "Payment disputed".

## Stripe

Premier's Stripe mode is `STRIPE_MODE`: test unless it is `live` and `STRIPE_ALLOW_LIVE` is true. A one-time year's line is inline `product_data` (the catalog Prices are for subscriptions and the add checkout). Checkout's line names the plan and what it gives, never a multiplier: "Upgrade · Mesita Pro · Shows up higher · US$100 for one year · \<place>", "Renewal · … for one more year", "Upgrade · Mesita Pro to Mesita Max · Shows up highest · \<amount> until \<date>". The guest's Stripe customer is in `consumer_stripe_customers`, one per guest per mode. `discovery_config` holds no Premier prices.
