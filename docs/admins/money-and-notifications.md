# Money and Notifications settings

Two settings sections the server reads on every call, with no cache: the **money** switches, edited on Settings › Prices, and the **notifications** switches (which events send a push), edited on Settings › Notifications. A saved value is obeyed from the next request. This page describes both sections and the console cards that edit them.

## Money

### What the section holds

The `money` section of `admin-config-get` and `admin-config-update` (`_shared/admin/config-section-money.ts`) reads and saves five keys of `app_config.money_config`:

- `buying_paused`: true stops every voucher sale.
- `guest_pay_window_minutes`: the minutes a guest has to pay for a voucher, a whole number from 5 to 120 (5 when the key is missing).
- `express_wallets`: a list of `apple_pay` and `google_pay`. An empty list turns express pay off.
- `guest_grace_seconds` and `waiter_grace_seconds`: how long Pay Bill tolerates a silent guest and a silent waiter, each a whole number from 15 to 600.

**The pay window** is the voucher purchase's clock. It is read once when a purchase opens and kept on the purchase, so a save only affects purchases opened after it. The place's credit room is held for that window plus 20 minutes. See [Vouchers](../vouchers/README.md).

**The grace keys** are the disconnect tolerance of [Pay Bill](../pay-bill/README.md). Until someone saves another value they read 30 (guest) and 15 (waiter), the constants `GUEST_GONE_SECONDS` and `GONE_SECONDS` in `_shared/wallet/money-config.ts`. Pay Bill reads them through `readPayBillGrace` once per bill poll and once per run of the silent sweep. A stored value from 15 to 600 is used as stored; 1 to 14 reads as 15; anything else, or a failed read, reads the defaults. The floor, `GRACE_FLOOR_SECONDS`, is the 5-second throttle on `pay_bill_seen` stamps (`SEEN_STAMP_SECONDS`) plus two 5-second bill polls (`BILL_POLL_SECONDS`): a shorter grace would end the checkout of a phone that never left. A test fails if the poll or the throttle moves without the floor.

### Saving

- A save sends only the keys it changes; the server lays them over the stored blob. Keys the section does not own (`sending_live`, the settle bounds) stay as stored and are ignored if sent, as is any unknown name.
- **Switches** (`MoneyStatusCard.tsx`, MESITA-7322) is a read-only card under Money: whether Mesita's fee is charged (`money_config.collect_fee`), whether Gift Credits is live (`sending_live`) and its wait in days (`gift_dispute_window_days`), the most vouchers in one payment (`BASKET_MAX_QTY`), the most credit one guest may hold at one place per currency (`guest_credit_limit` in the database), how many guests pressed "Tell me when it's ready" on Bids (`bid_interest`), and every feature flag of `_shared/core/flags.ts` with its state. The `money` section's read answers them as `status` (`readMoneyStatus` in `config-section-money.ts`); a piece that cannot be read is null and never fails the read. Nothing on the card saves: each value changes by a migration (MESITA-6253).
- A bad value (a window outside 5–120, an unknown wallet, seconds outside 15–600) answers 400 and writes nothing.
- Every save is conditional on `app_config.updated_at`: the page's `expectedUpdatedAt` when sent, else the stamp the handler just read. Of two racing saves, one answers 409 `config_conflict`. The stamp covers the whole row, so a save of another section at the same moment also causes a 409.
- Every answer carries `limits`, the ranges a save is checked against.

### Exchange rates

The read also carries `fx`: the newest stored row of `fx_daily_rates` for each voucher currency other than the dollar (MXN, CAD), to 4 decimals, with its ECB date, whatever its age (`readMoneyFx`). The read calls no rate provider and writes nothing. A currency with no stored rate says "No exchange rate stored yet. One is stored when a credit line is previewed or signed." The only writer of `fx_daily_rates` is `usdRate()` in `_shared/business/fx.ts`, run when a credit line is previewed or signed, when a reservation call is costed, and when [Payouts](payouts.md) compares pesos owed with the dollars its Stripe account holds; there is no cron.

### The Money card

The **Money** card on Settings › Prices (`MoneyConfigCard.tsx`; callers `getMoneyConfig` and `updateMoneyConfig` in `payments/money-config.ts`) edits the section for every place:

- **Pause buying**, **Apple Pay** and **Google Pay** switches.
- **Ticket window**: the pay window. Its help line says an unpaid purchase is cancelled after it and one already open keeps its minutes.
- **Pay Bill disconnect tolerance**: the guest and waiter grace ("Pay Bill obeys it from the next poll."). The card shows the number the checkout actually obeys.
- **Exchange rate**: each stored rate with its ECB date, read-only.

Every control is marked Enforced. The ranges beside each number are the server's `limits`; without them the numbers are read-only. Save sends only the keys that changed. On a 409 the card reads the section again: if the keys being saved still hold what the page loaded (another section moved the stamp), it saves once more on the fresh stamp; otherwise it shows Reload. Refusals show in the server's words. The wallets compare as a set, so the same wallets in another order are not a change.

## Notifications

Which events send a push to a guest's phone, one on/off switch per event type. The switches decide only the push on iOS and Android; Me › Notifications in the app still lists every event. How notifications and pushes work as a whole is in [Notifications](../notifications/README.md).

### The event types

The event types and their defaults are code: `PUSH_EVENTS` in `supabase/supabase/functions/_shared/notifications/policy.ts`. All are on by default.

- Voucher bought: principal credited (`voucher_principal_credited`)
- Bonus credited (`bonus_credited`)
- Bill payment completed (`bill_payment_completed`)
- Reservation made (`reservation_made`)
- Reservation finished: confirmed, declined, expired, cancelled by the place (`reservation_finished`)
- Reservation needs the guest's answer: counter-offer, change proposed (`reservation_needs_answer`)

Four more events exist on the server and are not listed on the page, because each belongs to a feature that is built and switched off, so its switch decides nothing today (MESITA-7318): `bid_team`, `bid_guest`, `commerce_ended` and `guest_payouts`. The server keeps each one and its default (on); `OFF_FEATURE_EVENTS` in `notifications/switches.ts` names them, and an event comes back to the page by leaving that set. What each covers is in [Push switches](../notifications/switches.md).

### How the switches are read

The switches live in one column, `app_config.notifications_config` (event type → true or false). A missing key, a value that is not true or false, or a failed read all fall back to the default. The one reader is `pushAllowed(admin, eventType)`, called by the push sender before every push with no cache, so a saved switch decides the next push. A switch that is off sends nothing, but the Me › Notifications row is still written.

A push to a place's team needs two switches: the event's switch here and the member's own switch in Mesita Business (`place_members.notify`, read through `teamSwitchesFrom` in `_shared/business/team-push.ts`).

### The section and the page

The console reads and writes the `notifications` section of `admin-config-get` and `admin-config-update` (`_shared/admin/config-section-notifications.ts`). The read answers every switch plus `known`: each event type's name, words and default, so the page draws its list from the server. A save sends only the switches it changes and must carry `expectedUpdatedAt`; with none, or after anyone saved since, it answers 409 `config_conflict`. A value that is not true or false, or an unknown event type, answers 400.

**Settings › Notifications** (`/notifications`) shows one row per event type, in the server's order: the name, one line saying when it fires (`WHEN_IT_FIRES` in `apps/web-admin/src/app/(app)/notifications/switches.ts`; an event it does not know has no line), and a switch. The card is marked Enforced once ("The push sender asks these before every push."). The header says the switches control push on iOS and Android only. A flip saves only that switch, and the switch moves only once the server answers with what it saved. A 409 leaves the screen as it was and says to reload; a failed load disables every switch.
