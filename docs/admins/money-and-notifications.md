# Money and Notifications settings

The **money** switches are a settings section the server reads on every call, with no cache, edited on Settings › Prices. A saved value is obeyed from the next request. The push switches have no admin page (MESITA-7367); they are at the end of this page.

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
- **Switches** (`MoneyStatusCard.tsx`, MESITA-7322) is a read-only card under Money: whether Mesita's fee is charged (`money_config.collect_fee`), whether Gift Credits is live (`sending_live`) and its wait in days (`gift_dispute_window_days`), the most vouchers in one payment (`BASKET_MAX_QTY`), the most credit one guest may hold at one place per currency (`guest_credit_limit` in the database), and how many guests pressed "Tell me when it's ready" on Bids (`bid_interest`). Every feature flag of `_shared/core/flags.ts`, with its state, comes in the same answer and is shown on Settings › Etcetera, in the read-only **Features** card (`security/FeaturesCard.tsx`, MESITA-7374: Prices is for prices). The `money` section's read answers them as `status` (`readMoneyStatus` in `config-section-money.ts`); a piece that cannot be read is null and never fails the read. Nothing on the card saves: each value changes by a migration (MESITA-6253).
- A bad value (a window outside 5–120, an unknown wallet, seconds outside 15–600) answers 400 and writes nothing.
- Every save is conditional on `app_config.updated_at`: the page's `expectedUpdatedAt` when sent, else the stamp the handler just read. Of two racing saves, one answers 409 `config_conflict`. The stamp covers the whole row, so a save of another section at the same moment also causes a 409.
- Every answer carries `limits`, the ranges a save is checked against.

### Exchange rates

The read also carries `fx`: the newest stored row of `fx_daily_rates` for each voucher currency other than the dollar (MXN, CAD), to 4 decimals, with its ECB date, whatever its age (`readMoneyFx`). The read calls no rate provider and writes nothing. A currency with no stored rate says "No exchange rate stored yet. One is stored when a place opens the balance limit request." The only writer of `fx_daily_rates` is `usdRate()` in `_shared/business/fx.ts`, run when a balance limit is shown, requested or goes live, when a reservation call is costed, and when [Payouts](payouts.md) compares pesos owed with the dollars its Stripe account holds; there is no cron.

### The Money card

The **Money** card on Settings › Prices (`MoneyConfigCard.tsx`; callers `getMoneyConfig` and `updateMoneyConfig` in `payments/money-config.ts`) edits the section for every place:

- **Pause buying**, **Apple Pay** and **Google Pay** switches.
- **Ticket window**: the pay window. Its help line says an unpaid purchase is cancelled after it and one already open keeps its minutes.
- **Pay Bill disconnect tolerance**: the guest and waiter grace ("Pay Bill obeys it from the next poll."). The card shows the number the checkout actually obeys.
- **Exchange rate**: each stored rate with its ECB date, read-only.

Every control is marked Enforced. The ranges beside each number are the server's `limits`; without them the numbers are read-only. Save sends only the keys that changed. On a 409 the card reads the section again: if the keys being saved still hold what the page loaded (another section moved the stamp), it saves once more on the fresh stamp; otherwise it shows Reload. Refusals show in the server's words. The wallets compare as a set, so the same wallets in another order are not a change.

## Notifications

The admin console has no Notifications page (Pato, 2026-12-18, MESITA-7367): a guest will set their own notifications in the guest app's settings, and a place's team has no app in the MVP, so there is nothing for staff to set. The `notifications` section of `admin-config-get` and `admin-config-update` left with the page.

The server still asks one switch per event type before every push (`pushAllowed` in `supabase/supabase/functions/_shared/notifications/policy.ts`), read from `app_config.notifications_config`. The column is empty, so every event reads its default, on. [The switches](../notifications/switches.md) lists the event types.
