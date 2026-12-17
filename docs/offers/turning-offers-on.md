# Turning offers on

How a place's offers go on and off: the owner's switches in Business › Commerce, the gates each switch passes, the panel that shows how a sale divides, and Mesita's override above the owner. The page itself, card by card, is [Business app › Commerce](../business-app/payments.md); the owner's first pass through it is [Business app › Onboarding: Commerce](../business-app/onboarding-payments.md).

## From steps to switches

Business › Commerce (`/places/<id>/payments`, `payments/CommercePage.tsx` in `apps/web-business`, and the phone's Business side) has three sub-pages, Setup · Payments · Terminate ([Commerce](../business-app/payments.md#three-sub-pages)). Where the offers stand is read on the server every time:

- **The steps**, until the place is onboarded (`OnboardingView.tsx`): a "How it works" card that shows the vouchers as the server's catalog prices them in the place's currency, Mesita's fee and the bonus wait, then three steps: Connect Stripe, Open the Credit Account, Request your first credit line. Each step's state and lock is the server's (`onboarding` in `business-place-get`).
- **The switches**, once it is, on Payments (`PaymentsPanel.tsx`): the Switches table, then an Activity banner that links to Activity and Payouts (`ActivityBanner.tsx`). The accounts behind them (`AccountsCard.tsx`: the Stripe account, the Credit Account, the credit line and its lines table) are on Setup. The page draws no numbers: the fee breakdown has no screen ([Credits › The fee breakdown](../credits/fee-breakdown.md)).

"Onboarded" is one rule, `placeOnboarded` (`apps/web-business/src/lib/onboarding.ts`): the place has ever held an approved credit line in its own currency (`ever_approved_line`). That is stricter on purpose than the two conditions that unlock the voucher switches: without a live line the vouchers stay paused (`no_line`), so Stripe and a signature alone sell nothing. The rule is one-way (a line that ends, or Stripe that stops charging, never sends a place back to the steps), and a read the server could not answer counts as onboarded, so a failed read never hides the switches. No flag decides it. While a request waits, the steps read the lines again when the owner returns to the tab and once a minute; when a line goes live the page refreshes and the server draws the switches.

## The switches

Each switch is a column of `place_settings`, written one at a time by `business-payment-set` (body `{ place_id, key, enabled }`, owner and Mesita staff only). The answer carries every setting.

| Key | What it is | Gate |
| --- | --- | --- |
| `voucher_200`, `voucher_5000` | Small and Big | On needs the Credit Account signed at the current terms version (409 `needs_contract`, "Sign the Credit Account first." or "The Credit Account has new terms: sign the new version.") and the Stripe account charging (409 `needs_stripe`). On also sets Accept Stripe Payments on. |
| `cash_payments` | Pay Bill: guests pay the bill at the table through Mesita | Off refuses a new bill at the place (`service-bill-open` 409 `pay_off`). On is refused while Mesita holds Pay Bill off (409 `pay_off_by_mesita`). Whatever the switch says, Pay Bill waits for an active Commerce account ([Where checkout is on](../pay-bill/pay-is-waiter-led.md#where-checkout-is-on)). |
| `pay_cards` | Mesita Payments: Pay Bill by card | On needs the Stripe account charging. |
| `stripe_payments` | Accept Stripe Payments | Off is refused while any offer is on (409 `offers_on`). |
| `bids` | Take bids ([Bids](../bids/README.md)) | None; default on. |

- **Off needs nothing** and asks first in the page. Off stops new sales, never the credit guests already hold.
- **The gate runs only at switch-on.** If Stripe later stops charging, voucher sales pause and nothing else changes.
- **Refused keys**: `prepayments` is derived (on exactly while a voucher is) and refused as a key; `voucher_welcome`, `loyalty_cards` (cashback) and `voucher_vip` are refused 400 `unknown_switch`; `voucher_1000` (Medium, off sale) is refused On and still takes Off.
- There is no switch for credits: a guest's credit is always accepted where Pay Bill is on.
- **The owner tunes no number.** Prices and bonuses are Mesita's ([Vouchers › Catalog and prices](../vouchers/catalog-and-prices.md)).

## The Switches table

The two vouchers are rows of Commerce › Payments › Switches (`SwitchesTable.tsx`), between Bill and Bid: Voucher - Small and Voucher - Big, each with its green mark, the bonus as a green chip by the name, one paragraph built from the server's split (catalog `fee_cents` / `place_cents`): "The guest pays MX$2,000 now. You receive MX$1,900 now, after Mesita's 5% (MX$100). Mesita pays the card fee. You owe them MX$2,400 to spend at your place. The credit never expires." (without the split, the shorter "The guest pays MX$2,000 now. You owe them MX$2,400 to spend at your place. The credit never expires."), Mesita's fee from the server (`fee_rates`) and the switch. Bill and Bid say the same of their own fee. A voucher that is off is never hidden.

When the vouchers cannot sell, an amber strip above the table says why, reading the same reason the guest's offer uses (`vouchers_paused`): with `no_line`, "Voucher sales start once Mesita approves a credit line for this place." with a link to request one; with `limit`, the used-up line. The page's sentences read in English, Spanish and Portuguese (`offers.*` in the web-business catalogs).

## Mesita's override

Mesita can switch a place's vouchers or Pay Bill off above the owner: `place_settings.admin_vouchers_off` and `admin_pay_off`. They never write the owner's switches, so clearing one returns the place to the owner's own settings.

- **Where**: Admin › Credit lines, the All places list (`apps/web-admin/src/app/(app)/credit-lines/PlaceActions.tsx`), through `admin-place-offers-set` (super admins). A note is required to switch one off; each change is an `admin_operator_events` row.
- **A closed place** is refused with 409 `place_closed` before anything is written, and its switches are disabled until it is reopened. The trigger `internal.place_settings_closed_guard` holds the same rule for every writer: no write may turn either override back to false while `places.closed_at` is set ([Closure](../closure/README.md)).
- **While vouchers are off**, every voucher reads "Not available", the buy door refuses `not_available`, and the place earns no payment points for its vouchers ([The score › Payments](../discovery/the-score.md#payments)).
- **While Pay Bill is off**, no bill opens, the owner's switch reads Off and locked with "Mesita switched Pay Bill off at this place.", and the guest cannot spend credit there. The credit stays the place's debt.
