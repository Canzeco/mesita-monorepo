# One-time purchases

A one-time year is what every Premier door sells today: one Stripe Checkout payment on Mesita's own account, in US dollars, card only, for 365 days of Premier (US$200; Max is retired and no door sells it: a start for tier 2 answers 400 `tier_retired`, MESITA-6696). Nothing renews, no invoice is made, no card is saved. The paid days land in `place_manual_premier`, and the place's level follows them. The server decides everything; the client sends only `place_id`, `tier` and `return_url`, never a price or a kind. With `premier_subscriptions` on, the two Premier doors stop selling these years and open a subscription instead ([Premier subscriptions](subscriptions.md)).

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

1. **Checks before Checkout.** `premier_refill_check` runs the refusals `premier_add_days` would answer. Owning the place never gates the sale: anyone may buy for any place, claimed or not (MESITA-6931, Pato 2026-12-14); the place's seats are read right before the first write only to know whether the payer is its live owner, for the saved code. Then the referral code, then the prices (strict), all before any row or Stripe call.
2. **One open purchase per place, across both plans** (with `genesis_premier_plans` on; always for a purchase with no sign-in, below). The same guest pressing again for the same plan and price gets their live Checkout back (`resumed: true`, with the fields a new start answers). Their open Checkout for another plan or price is closed, never resumed as this one. While another guest's Checkout is open the start answers 409 `in_progress`, and the read marks every plan `available: false` with that code. An ended Checkout is settled first, and an expired one clears the way. After its own insert each start looks again and steps back before any Stripe call, so two Checkouts never open.
3. **Nothing is granted until Stripe says this purchase's own session is paid**, with the right amount, currency and mode (`_shared/wallet/checkout-session.ts`). Then `premier_refill_settle`, under the purchase's row lock, moves open → paid and writes the days: an upgrade through `premier_upgrade_apply`, new and renew through `premier_add_days` (source `purchase`), each keyed `purchase:<id>`, so a settle run twice grants once.
4. **A refusal at settle** (the place changed while the guest paid) adds nothing. In test mode it is refunded (Idempotency-Key `refill-refund-<purchase id>`) and reads refunded. In live mode, or when the refund fails, it reads `refund_needed` and Pato refunds it in the Stripe dashboard; there is no admin button for it.
5. **Races.** An upgrade and a renewal can race in either order; one is refused and refunded. A renewal settled after an upgrade is refused `downgrade`; an upgrade settled after a renewal is refused `quote_stale`.

**Three paths settle**, all through the same settle: the page's read settles the buyer's own open purchases on that place; `cron-premier-sync` sweeps open and paid purchases older than 2 minutes every 5 minutes and recomputes the level; and `webhook-stripe-platform-event` (Stripe's webhook for Mesita's own account, `_shared/premier/platform-events.ts`) settles a paid session. While the webhook's signing secret is empty it answers 503 `not_configured`, and the read and the cron settle everything.

**A refund or dispute made in Stripe** stamps the purchase `refunded` (a full refund only) or `disputed`. The days it granted stay. A purchase paid with a referral code takes its commission back ([Referrals](../referrals/README.md)).

**A place that already has Premier is extended, never overlapped** (`decision:` MESITA-6931, reversible). `premier_refill_check` names the purchase `renew` and its end a year after the running one; at settle `premier_add_days` queues the 365 days behind every day queued, so the new year starts when the current one ends. It is the same rule the owner's purchase in Business already follows (the same `startRefill`), on every door, owner or not. `premier_refill_check`'s 731-day cap allows the running year and one queued year; a third answers `cap_reached` ("one more year already queued").

When the place already runs at or above the pack's tier, the start answers a notice: "This place already has \<plan>; your Upgrade keeps \<plan> until \<date>" (`refillNotice`). A Max pack queues after the Max days queued, a Pro pack after every queued day.

## The guest's Edge Functions

| EF | Body | Success | Refusals |
|---|---|---|---|
| `consumer-premier-refill-start` | `{place_id, tier: 1 or 2, return_url, partner_code?}` | `{ok: true, url, notice?, resumed?}` | HTTP 200 `{ok: false, code}`: `not_found` · `code_not_found` · `expired` · `code_first_only` (the place already paid for Premier, MESITA-6698) · `partner_codes_off` · `below_minimum` (the referral code) · `archived` · `unlisted` · `cap_reached` · `downgrade` · `upgrade_needed`; 409 `in_progress`; 503 `stripe_unavailable` · `partner_code_unavailable` · `prices_unavailable`; 400 `place_invalid` · `tier_invalid` · `return_url_invalid` |
| `consumer-premier-refill-get` | `{place_id, session_id?}` | `{ok: true, level, signed_in, owner, plans, no_refund, refill: [{tier, starts_at, ends_at, source}], subscription: null, packs: [{tier, days, price_cents, currency, kind?, ends_at?, available, code?, notice?}], purchase?: {status, line, tier, ends_at}}` | 404 `not_found` |

`subscription` in the read is always null; the subscription views are elsewhere ([Subscription views](subscription-views.md)). When the place's live owner pays and sends no code, the place's saved referral code is applied and checked again; a valid code the owner sends is saved for the place ([Referrals](../referrals/README.md)).

The guest's line per status: open "Waiting for payment" · expired "Checkout expired, nothing charged" · paid "Paid — the Upgrade is being added" · granted "Added: \<plan> until \<date>" · refunded "Refunded" · refund_needed "Paid — we will refund you" · disputed "Payment disputed".

## With no sign-in

mesita.ai's Upgrade page for a place ([A place on the web](../guest-web/place.md#the-upgrade-page)) buys the same year with **no sign-in**, through two functions of its own (MESITA-6904, Pato 2026-12-14). They read no session: a session sent is ignored. `startAnonymousRefill` in `_shared/premier/refill-checkout.ts` runs the very `startRefill` above with no payer, and `readRefill` reads with `anonymousBuyer`.

- **Who may buy:** anyone, for any place, claimed or not (MESITA-6931). A place that already has Premier gets one more year queued after the running one, at the full stored price: never a second year overlapping it, never a refund (below).
- **The price** is Admin › Pricing's, read strictly. The body carries only `place_id`, `return_url` and an optional `partner_code`: never a tier (it is Premier), a price or a kind. `return_url` must be `/place/<slug>/upgrade` on a Mesita address (`isWebUpgradePageUrl`).
- **The purchase** has `consumer_id` null, Checkout names no Customer and asks for the email itself, and the session's metadata carries no `consumer_id`. The days are granted by `guest`.
- **One open purchase per place, always**, whatever `genesis_premier_plans` says. A second press with the same code gets the open no-sign-in Checkout back (`resumed: true`); with another code, or none, it closes that one and opens a new one; a signed-in guest's open Checkout answers 409 `in_progress`, and a signed-in guest meets a no-sign-in one the same way. The read never counts an open no-sign-in Checkout as someone else's, so the page keeps its button.
- **A referral code** works as on the other doors: 20% off the place's first Premier purchase, checked again at the start, the commission paid at settle. No code is saved for the place, since no owner pays.
- **Limits:** the caller's address must be known (400 `address_unknown`), and each start takes one of Creation's starts per address per hour, the count the anonymous Add a place spends (429 `slow_down`). A typed code takes a slot of `partner_code_checks_per_session` by hashed address.
- **Settling:** Checkout returns to the page with `?refill=<session>`; the read with `session_id` settles that purchase through the same settle when it has no buyer and this place, and answers `purchase`. The Checkout's id, known only from the return address, is the capability: a guest's own purchase reads null. `cron-premier-sync` and the webhook settle it like any other.
- With `premier_subscriptions` on, the start answers `sign_in_needed` and sells nothing: a subscription needs a payer.

| EF | Body | Success | Refusals |
|---|---|---|---|
| `consumer-premier-anonymous-start` | `{place_id, return_url, partner_code?}` | `{ok: true, url, notice?, resumed?}` (+ the code's `partner_code`, `list_cents`, `discount_cents`) | as `consumer-premier-refill-start`, plus 400 `address_unknown`, 429 `slow_down` and `sign_in_needed` |
| `consumer-premier-anonymous-get` | `{place_id}` · `{place_id, session_id}` · `{place_id, partner_code, list_cents?}` | the read above with `signed_in: false`, `owner` none or other, and `partner_codes`; with `session_id`, `purchase`; with `partner_code`, the code check's answer | 404 `not_found` · 400 `address_unknown` (a code check) |

## Stripe

Premier's Stripe mode is `STRIPE_MODE`: test unless it is `live` and `STRIPE_ALLOW_LIVE` is true. A one-time year's line is inline `product_data` (the catalog Prices are for subscriptions and the add checkout). Checkout's line names the plan and what it gives, never a multiplier: "Upgrade · Mesita Premier · Shows up higher · US$200 for one year · \<place>" and "Renewal · … for one more year" (the Pro to Max upgrade line is unreachable since Max is retired). The guest's Stripe customer is in `consumer_stripe_customers`, one per guest per mode. `discovery_config` holds no Premier prices.
