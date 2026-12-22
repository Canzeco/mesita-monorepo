# Capabilities

A capability is a whole product of Mesita that the admin console can hide everywhere with one switch (Pato, 2026-12-22, MESITA-7700: "they are hidden, not deleted"). There are five, **Reservations**, **Payments**, **Card**, **Premier** and **Rewards**, on the admin console's **Capabilities** page (`/capabilities`), the row under Account at the top of the rail. A switch is for all of Mesita, never for one place. Off, the product is on no screen, and that is all: the back end keeps doing everything it does today (Pato: "everything keeps running, you only hide it in the UI"). On brings every screen back as it was.

## Where the switches live

- **The store.** `app_config.capabilities_config`, a JSON column on the one `app_config` row, with five boolean keys: `reservations`, `payments`, `card`, `premier`, `rewards`. A key that was never saved reads its default: Reservations, Payments and Premier **on**, Card and Rewards **off**. A failed read answers the defaults too, so a database hiccup never hides a product. The column is born empty, which is today's behaviour.
- **The reader.** `supabase/supabase/functions/_shared/core/capabilities.ts` is the one reader: `readCapabilities(admin)` answers the five states, `capabilityRefusal(admin, name)` answers a door's refusal. Nothing is cached, so a save is live at the next request, with no deploy.
- **The page.** One box, five switches in that order, one Save, FAQs last. It is the `capabilities` section of `admin-config-get` and `admin-config-update` ([Settings](configurations.md)): a save sends only the switches that moved, with the stamp the page loaded, and a 409 `config_conflict` writes nothing. Save asks once, naming each product that goes off or comes back.
- **Not a feature flag.** A [feature flag](../operations/feature-flags.md) is off when missing and changes only by a migration; it ships unfinished work dark. A capability is a finished product an operator switches from the console. The `bids` flag still exists: Bid Credits needs both it and Payments.

## The back end keeps running

No score, scheduled job, webhook, balance, debt, payout or clock reads a capability. A reservation already booked is called, confirmed, changed and cancelled as always; money in flight settles; a paid Premier year keeps counting down **and keeps its Discovery benefit** while Premier is hidden (Pato: "do not turn the benefit off").

**The one exception** (a `decision:` on MESITA-7700, not Pato's words): the Edge Functions that **start** something new refuse while their switch is off, because an older phone build still draws the button. Each asks `capabilityRefusal` before any product work and answers **404** `{ ok: false, code: "not_available", capability, error }`. The doors, pinned by `_shared/core/capabilities-doors.test.ts`:

| Capability | Doors that refuse |
| --- | --- |
| Reservations | `consumer-reservation-create` |
| Payments | `consumer-voucher-buy`, `consumer-bid-send`, `consumer-gift-send`, `consumer-pay-code-get` (a new code only), `service-sign-in` (by a scanned code), `service-bill-open`, `business-payment-onboarding-start` |
| Premier | `business-premier-start`, `consumer-premier-refill-start`, `consumer-premier-upgrade-start`, `consumer-premier-anonymous-start` |
| Card | none: nothing is built |
| Rewards | all eight Rewards doors, reads included: `business-rewards-get`, `business-rewards-save`, `business-rewards-members-list`, `consumer-reward-card-get`, `consumer-reward-join`, `consumer-reward-leave`, `service-reward-scan`, `service-reward-redeem` |

Every other function answers as always: a bid's cancel and a place's answer to it, a bill's send and close, cash received, a reservation's change, cancel and confirm, every Stripe webhook and every scheduled job.

## How the apps learn it

Clients never read the column. The reads they already call carry the answer:

- `consumer-profile-get` answers `capabilities` beside `flags`, for the guest phone app.
- `business-identity-get` answers `capabilities` beside `flags`, for the Business apps.
- `consumer-place-get` answers `place.capabilities`, and the place itself already reads as a place without the product: Reservations off, `reservations_enabled` and `reservable` are false; Payments off, `money` is null and `bids` false; Premier off, `boost_tier` is 0 and `can_upgrade` false.
- `consumer-places-list` answers `capabilities` at the top, and every card row is already a row without the product: no offers, no percent, no Premier tier (`withVouchersUpTo`, `_shared/business/payments-list-row.ts`). These blanks change what a screen is told, never the ranking or anything stored.

A client with no `capabilities` in its answer (an older server, a failed read) draws the defaults.

## What each switch hides

**Reservations.** For guests: the Reserve button on cards and on every place, the reserve page, and Me › Reservations, on the phone and on mesita.ai. For places: Activity › Reservations and the reservations box on Profile. No new reservation is created. A table already booked stays booked and runs its course.

**Payments.** For guests: the phone's Pay tab (only that tab leaves the bar); Buy, Bid and Gift Credits and Pay Bill everywhere; the percent pills and bonus buttons on cards and places. For places: the Payments page, the Bids page and the money pages of Activity. For staff: the Service page starts no bill and says payments are off. The Business page carries the same name, Payments (MESITA-7711).

- **Money keeps moving.** A payment already taken lands, a bid already sent can be cancelled or runs out, a bill already open is sent and closed, and a place is still paid.
- **A guest who holds credits** sees nothing about them while Payments is off: no Pay tab, no balance, no way to spend, gift or add. The balance stays stored and is there again, unchanged, when the switch is back on; credits never expire.

**Premier.** The Premier page in the Business app, the Upgrade entry for guests, every Premier seal and mention. Only that: Discovery still gives a Premier place its slot and its factor ([Signals](../discovery/signals.md#the-premier-factor)), it just wears no seal, and a paid year keeps counting down.

**Card.** Nothing exists. Card, the place's own Mesita card, is designed and not built. The switch is stored, default off.

**Rewards.** Every Rewards door: the owner's settings and numbers, the guest's card, joining and leaving, the scan and Given ([Rewards: the doors](../rewards/doors.md)). No screen draws it yet. Default off.

## How a Business page gets its switch

One list, `PAGE_CAPABILITY` in `apps/web-business/src/lib/page-capability.ts`, names the capability of **every** page of a place, or null for none; the phone's Business app gets a copy from `deno task sync-shared`. A page missing from it does not compile, on either app (MESITA-7723). Three things read it, always through `tabOn`: the menu rows, Activity's sub-pages, and the address. On the web each page calls `requireTab("<page>")` and answers 404 while its switch is off; on the phone the place frame sends the address to the place's first page. No menu reads a switch by itself. The list cannot tell a wrong null from a right one.

> **When Card or Rewards is built:** its page is added to `PLACE_TABS` on both apps and to `PAGE_CAPABILITY` with `card` or `rewards`; its row is `row("<page>")` in the marked slot of `BusinessShell.tsx` and `access/menu.ts`; its web page calls `requireTab`. A function that starts something new asks `capabilityRefusal(admin, "<name>")` first and is added to the door list in `capabilities-doors.test.ts`. Rewards already has its eight doors.

## Not the same as a pause

Pause buying ([Pricing](money-and-notifications.md)) and Stop all calls (Reservations) hold one action back and keep the product on screen. A capability removes the product from every screen.
