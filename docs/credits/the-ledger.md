# The ledger

Underneath every balance is one append-only ledger in Postgres, written only by service-role RPCs that Edge Functions call. This file names the tables, the locks, the reads and the three paths that settle money with Stripe. Clients never touch these tables: they call Edge Functions.

## The tables

| Table | What a row is |
| --- | --- |
| `commerce_accounts` | One [Merchant account](../credit-lines/commerce-accounts.md) of a place, at most one open. Signatures, credit lines, purchases, entries, gifts and payments each name theirs in `commerce_account_id`, stamped by a trigger. |
| `commerce_refunds` | What one guest is owed from a Merchant account that ended, one row per guest; their sum is the account's debt ([Terminate a Merchant account](../credit-lines/terminate-a-commerce-account.md)). |
| `wallet_purchases` | One voucher unit (or a won bid) bought by a guest: price, bonus, Mesita's fee, Stripe ids, status, pay window, origin. `paid_by` says who paid, the `customer` or [`quick_checkout`](../vouchers/quick-checkout.md), whose `consumer_id` stays empty until someone takes it (`claimed_at`). A basket is several rows, one lead under the guest's `request_id` and followers pointing to it (`basket_lead_id`). A won bid is a row with `voucher = 'bid'`. |
| `wallet_entries` | The ledger: every credit and debit, each with `available_at` (when it turns spendable). Kinds include a purchase's paid part and its bonus, spends on a bill, `gift_out`, `gift_in`, `gift_back`, refunds and reversals. |
| `wallet_entry_lines` | Which credit line each entry drew on or repaid (oldest line first). |
| `wallet_payments` | Credit held or spent on a bill, and the part paid outside. |
| `wallet_gifts` | A credit link a guest sent: `open`, `claimed` or `taken_back`. |
| `voucher_links` | The link of each voucher bought with Quick Checkout: its key, hashed and sealed, and the email it goes to. |
| `wallet_dispute_holds` | Credit an open card dispute holds. |
| `stripe_connect_events`, `stripe_platform_events` | Each Stripe event seen once, from the places' accounts and from Mesita's own. |
| `place_payment_accounts` | The place's Stripe Connect account as last synced. |
| `place_settings` | The place's switches (vouchers, Pay Bill, cards, bids) and Mesita's override above them. |
| `place_credit_lines`, `credit_terms`, `credit_account_terms`, `loyalty_cards_contracts`, `fx_daily_rates` | Balance limits (one row per request), their terms, the Merchant account terms and signatures, and the daily exchange rates they use ([Balance limit](../credit-lines/README.md)). |
| `cashback_defaults` | The one package row: voucher prices and bonuses ([Vouchers › Catalog and prices](../vouchers/catalog-and-prices.md)). |
| `bid_config`, `wallet_bids`, `wallet_bid_places` | Bids ([Bids](../bids/README.md)). |

The live tunables (`buying_paused`, `sending_live`, `express_wallets`, the pay window, `collect_fee`) sit in `app_config.money_config`, read by `readMoneyConfig` (`_shared/wallet/money-config.ts`).

## The rules underneath

- **Locks.** A guest's money moves under `wallet_lock` (one guest, one place). A place's capacity moves under `internal.place_capacity_lock` (one place, the advisory key `wallet_purchase_cap`), so two buys on the last room give exactly one success.
- **Idempotent.** Every money RPC is service role only and idempotent on its request id: a retried tap finds its own row and never writes twice.
- **Append-only.** `wallet_entries` refuses UPDATE (except the SET NULL left when an account is deleted, and `wallet_voucher_claim` naming the owner of credit that had none), DELETE and TRUNCATE. A correction is a reversal entry. Only `admin_reset_database` empties it, by turning the setting `mesita.reset` on around its truncate and off after; a one-off cleanup turns `mesita.reset` on inside its own transaction.
- **Settling never waits on switches.** Credit lands whenever Stripe says a payment succeeded, whatever the place's switches read by then. Switches gate selling, never settling.

## The reads

- `consumer-wallet-get` answers every balance (Available, Pending, held, spendable, from `wallet_balances`), each place's entries with their ticket status, and the guest's gifts and open links. It first settles the guest's own open purchases with Stripe, under a 3-second budget.
- `consumer-vouchers-list` and `consumer-place-get` answer a place's offer: what sells, why not, the catalog, the guest's balance and the place's available credit ([Offers › The Offers page](../offers/the-offers-page.md)).
- `business-payments-get` answers the place's Stripe state, agreement, lines, limit, fee, offers and fee breakdown. `business-place-get` answers the onboarding state (`readOnboardingState` in `_shared/business/onboarding-state.ts`); a step whose read failed is unknown, never a false no.

## The settle paths

Three paths settle a voucher purchase with Stripe, and all write through the same RPCs (`wallet_credit_purchase` writes the credit once, under the purchase's row lock), so any two may race safely:

1. `webhook-stripe-event`, the Connect webhook: Stripe's signature, each event once. The primary path.
2. `cron-wallet-settle`, every 5 minutes (pg_cron job `settle-wallet`): settles a bounded batch, gives up on rows Stripe will never confirm (`needs_review`), fails stale `opening` rows and writes the "ready to spend" notifications when a bonus lands. It also settles the [payments of Commerce debts](../credit-lines/pay-the-debt.md) whose money Stripe made available.
3. The Wallet read (`consumer-wallet-get`).

A voucher purchase made in the app is paid by one PaymentIntent on the place's account, never by a Stripe Checkout, so the cron and the Wallet read settle it by reading that PaymentIntent (`settlePurchase` in `_shared/wallet/wallet.ts`). A purchase that names neither is closed once it is 31 minutes old. Only a Quick Checkout purchase names a Checkout session, and only its one settle step credits it: `settleQuick`, called by the webhook, the cron, its return page and its claim ([Quick Checkout](../vouchers/quick-checkout.md#one-settle-step)). `wallet_credit_purchase` refuses it from anywhere else.

`webhook-stripe-platform-event` hears Mesita's own account (place-add payments, Premier, application fees). A purchase the settle paths cannot resolve shows on Admin › Issues › Money issues, where staff can retry the settle (`admin-settle-retry`).

With the `realtime` flag on, database triggers tell the guest's channel when a balance or a purchase changes, and the screens read again ([Realtime](../realtime/README.md)).
