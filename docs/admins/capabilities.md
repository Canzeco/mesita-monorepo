# Capabilities

A capability is a whole product of Mesita that the admin console can hide everywhere with one switch (Pato, 2026-12-22, MESITA-7700: "they are hidden, not deleted"). There are four, **Reservations**, **Payments**, **Premier** and **Rewards**, on the admin console's **Capabilities** page (`/capabilities`), the row under Account at the top of the rail. A switch is for all of Mesita, never for one place. Off, the product is on no screen and the server refuses its requests; nothing stored changes, and on brings everything back as it was.

## Where the switches live

- **The store.** `app_config.capabilities_config`, a JSON column on the one `app_config` row, with four boolean keys: `reservations`, `payments`, `premier`, `rewards`. A key that was never saved reads its default: Reservations, Payments and Premier **on**, Rewards **off**. A failed read answers the defaults too, so a database hiccup never hides a product. The column is born empty, which is today's behaviour.
- **The reader.** `supabase/supabase/functions/_shared/core/capabilities.ts` is the one reader: `readCapabilities(admin)` answers the four states, `capabilityRefusal(admin, name)` answers a door's refusal. Nothing is cached, so a save is live at the next request, with no deploy.
- **The page.** One box, four switches in that order, one Save, FAQs last. It is the `capabilities` section of `admin-config-get` and `admin-config-update` ([Settings](configurations.md)): a save sends only the switches that moved, with the stamp the page loaded, and a 409 `config_conflict` writes nothing. Save asks once, naming each product that goes off or comes back.
- **Not a feature flag.** A [feature flag](../operations/feature-flags.md) is off when missing and changes only by a migration; it ships unfinished work dark. A capability is a finished product an operator switches from the console. The `bids` flag still exists: Bid Credits needs both it and Payments.

## The lock is the server

A hidden menu row is never the lock. Each product's Edge Functions ask `capabilityRefusal` before any product work and answer **404** `{ ok: false, code: "not_available", capability, error }`. The doors, pinned by `_shared/core/capabilities-doors.test.ts`:

| Capability | Doors that refuse |
| --- | --- |
| Reservations | `consumer-reservation-create`, `consumer-reservation-update` |
| Payments | `consumer-voucher-buy`, `consumer-bid-send`, `consumer-gift-send`, `consumer-pay-code-get` (a new code only), `service-sign-in` (by a scanned code), `service-bill-open`, `business-payment-onboarding-start` |
| Premier | `business-premier-start`, `consumer-premier-refill-start`, `consumer-premier-upgrade-start`, `consumer-premier-anonymous-start` |
| Rewards | none: nothing is built |

**Never refused:** what finishes something already started. A bid's cancel and a place's answer to it, a bill's send and close, cash received, every Stripe webhook and every scheduled job run whatever the switches say, and a reservation already made can still be cancelled or confirmed. Balances, debts and payouts are never written by a switch.

## How the apps learn it

Clients never read the column. The reads they already call carry the answer:

- `consumer-profile-get` answers `capabilities` beside `flags`, for the guest phone app.
- `business-identity-get` answers `capabilities` beside `flags`, for the Business apps.
- `consumer-place-get` answers `place.capabilities`, and the place itself already reads as a place without the product: Reservations off, `reservations_enabled` and `reservable` are false; Payments off, `money` is null and `bids` false; Premier off, `boost_tier` is 0 and `can_upgrade` false.
- `consumer-places-list` answers `capabilities` at the top, and every card row is already a row without the product: no offers, no percent, no Premier tier (`withVouchersUpTo`, `_shared/business/payments-list-row.ts`).

A client with no `capabilities` in its answer (an older server, a failed read) draws the defaults.

## What each switch hides

**Reservations.** For guests: the Reserve button on cards and on every place, the reserve page, and Me › Reservations, on the phone and on mesita.ai. For places: Activity › Reservations and the reservations box on Profile. No reservation is created or changed. A table already booked stays booked.

**Payments.** For guests: the phone's Pay tab (only that tab leaves the bar); Buy, Bid and Gift Credits and Pay Bill everywhere; the percent pills and bonus buttons on cards and places. For places: the Commerce page, the Bids page and the money pages of Activity. For staff: the Service page starts no bill and says payments are off. The Business page is still called Commerce; only this switch reads Payments.

- **Money in flight keeps settling.** A payment already taken lands, a bid already sent can be cancelled or runs out, a bill already open is sent and closed, and a place is still paid. No balance, debt, payout, webhook or job is touched.
- **A guest who holds credits** sees nothing about them while Payments is off: no Pay tab, no balance, no way to spend, gift or add. The balance stays stored and is there again, unchanged, when the switch is back on; credits never expire.

**Premier.** The Premier page in the Business app, the Upgrade entry for guests, every Premier seal and mention. Discovery ranks as if no place were Premier: the serving loader (`loadDiscoveryConfigWithMeta`) hands every feed's row with Premier ×1 and no slot, so no place takes a Premier slot or a multiplier, and no map dot wears the Premier colour ([Signals](../discovery/signals.md#the-premier-factor)). The stored feed table is untouched, and Admin › Discovery still shows it. A year a place paid for keeps counting down and works again when the switch is back on.

**Rewards.** Nothing exists. Rewards, a visits card for the phone's wallet, is designed and not built. The switch is stored, default off.

> **When Rewards is built:** every Rewards page reads `capabilities.rewards` from the read it already calls, and every Rewards Edge Function asks `capabilityRefusal(admin, "rewards")` first and is added to the door list in `capabilities-doors.test.ts`.

## Not the same as a pause

Pause buying ([Pricing](money-and-notifications.md)) and Stop all calls (Reservations) hold one action back and keep the product on screen. A capability removes the product from every screen.
