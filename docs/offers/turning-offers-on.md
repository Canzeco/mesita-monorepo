# Turning offers on

How a place's offers go on and off: the owner's switches in Business › Partner, the gates each switch passes, the panel that shows how a sale divides, and Mesita's override above the owner. The page itself, card by card, is [Business app › Payments](../business-app/payments.md); the owner's first pass through it is [Business app › Onboarding: Payments](../business-app/onboarding-payments.md).

## From steps to switches

Business › Partner (`/places/<id>/payments`, `payments/CommercePage.tsx` in `apps/web-business`, and the phone's Business side) is Account · Prepaid Vouchers · Capital, and on the web QR ([Payments](../business-app/payments.md#account-sell-capital-and-qr)), under the web menu's **Partner** row (MESITA-8162); the switches are Prepaid Vouchers', which these Docs also call Sell. Where the offers stand is read on the server every time:

- **The steps**, until the place is onboarded (`OnboardingView.tsx`): a "How it works" card that shows the vouchers as the server's catalog prices them in the place's currency, Mesita's fee and the bonus wait, then the three steps: Sign the Partner agreement, Connect Stripe, Get your limits (Mesita's approval is inside the third). Each step's state and lock is the server's (`onboarding` in `business-place-get`).
- **The switches**, once it is, on Sell (`PaymentsPanel.tsx`, Payments until MESITA-7557): the What guests can buy table and one footnote. The accounts behind them (`AccountsCard.tsx`: the Stripe account, the Partner account, the balance limit and its requests) are on Account. The page draws no numbers: the fee breakdown has no screen ([Credits › The fee breakdown](../credits/fee-breakdown.md)).

"Onboarded" is one rule, `placeOnboarded` (`apps/web-business/src/lib/onboarding.ts`): the place has ever held a live balance limit in its own currency (`ever_approved_line`). That is stricter on purpose than the two conditions that unlock the voucher switches: without a live limit the vouchers stay paused (`no_line`), so a place on a new Partner account sells nothing until it has one. The rule is one-way (a limit that ends, or Stripe that stops charging, never sends a place back to the steps), and a read the server could not answer counts as onboarded, so a failed read never hides the switches. No flag decides it. When the limit goes live the page refreshes and the server draws the switches.

## The switches

Each switch is a column of `place_settings`, written one at a time by `business-payment-set` (body `{ place_id, key, enabled }`, owner and Mesita staff only). The answer carries every setting.

| Key | What it is | Gate |
| --- | --- | --- |
| `voucher_200`, `voucher_1000`, `voucher_5000` | Small, Medium and Big | On needs the Partner account signed at the current terms version (409 `needs_contract`, "Sign the Partner agreement first." or "The Partner account has new terms: sign the new version.") and the Stripe account charging (409 `needs_stripe`). On also sets Accept Stripe Payments on. |
| `cash_payments` | Pay Bill: a bill can open at the place | **Not the owner's to switch** (Pato, 2026-12-22, MESITA-7661): the Sell row shows no switch and reads Always on. The server turns it on when the place's limit goes live and refuses Off (409 `pay_bill_always_on`). On is refused while Mesita holds Pay Bill off (409 `pay_off_by_mesita`). No reader of whether a bill may open looks at `cash_payments` any more: only Mesita's `admin_pay_off` and an active Partner account decide ([Where checkout is on](../pay-bill/pay-is-waiter-led.md#where-checkout-is-on)). |
| `stripe_payments` | Accept Stripe Payments | Off is refused while any offer is on (409 `offers_on`). |
| `bids` | Take bids ([Bids](../bids/README.md), switched off for every place today) | None; default on. |

- **What setup leaves on** (Pato, 2026-12-22, MESITA-7697): a place finishes setup with **Small and Medium on and Big off** (Medium since MESITA-8092: it starts where Small is). The columns are born `false`; when the place's first limit goes live, `putApprovedLimitLive` stores `voucher_200` and `voucher_1000` on (with `prepayments` and `stripe_payments`, as the owner's own switch would) and writes nothing for `voucher_5000`. So setup carries no large debt the owner did not choose, and turning Big on is the owner's own switch. That write happens once: a raise of the limit, or a second go-live call, writes no voucher switch, so the owner's later choice is never undone. Bonuses and Mesita's fee are untouched and the same at every place.
- **Off needs nothing** for a voucher and asks first in the page. Off stops new sales, never the credit guests already hold.
- **The gate runs only at switch-on.** If Stripe later stops charging, voucher sales pause and nothing else changes.
- **Refused keys**: `prepayments` is derived (on exactly while a voucher is) and refused as a key; `voucher_welcome`, `loyalty_cards` (cashback) and `voucher_vip` are refused 400 `unknown_switch`; a voucher taken off sale (`OFF_SALE_VOUCHERS`, none today) is refused On and still takes Off.
- There is no switch for credits: a guest's credit is always accepted where Pay Bill is on.
- **The owner tunes no number.** Prices and bonuses are Mesita's ([Vouchers › Catalog and prices](../vouchers/catalog-and-prices.md)).

## The What guests can buy table

The three vouchers are rows of Prepaid Vouchers (`SwitchesTable.tsx`), after Pay Bill (Bid Credits follows them only with the `bids` flag on): Small, Medium and Big Voucher, each with its green mark, the bonus as a green chip by the name, one paragraph built from the server's split (catalog `fee_cents` / `place_cents`): "The guest pays MX$2,000 now. You receive MX$1,900 now, after Mesita's 5% (MX$100). Mesita pays the card fee. You owe them MX$2,400 to spend at your place. The credit never expires." (without the split, the shorter "The guest pays MX$2,000 now. You owe them MX$2,400 to spend at your place. The credit never expires."), Mesita's fee from the server (`fee_rates`) and the switch. Bill and Bid say the same of their own fee. A voucher that is off is never hidden. Under the card's title one dated line (`offers.vouchersChanged`) says that since 2026-12-28 guests can buy Medium and Big's bonus is +20%, and that any voucher can be turned off; it comes out when every place has read it.

When the vouchers cannot sell, an amber strip above the table says why, reading the same reason the guest's offer uses (`vouchers_paused`): with `no_line`, "Voucher sales start once this place has a live balance limit." with a link to the Partner account; with `limit`, the used-up limit. The page's sentences read in English and Spanish (`offers.*` in the web-business catalogs).

## Mesita's override

Mesita can switch a place's vouchers or Pay Bill off above the owner: `place_settings.admin_vouchers_off` and `admin_pay_off`. They never write the owner's switches, so clearing one returns the vouchers to the owner's own settings and Pay Bill to Always on.

- **Where**: Admin › Approvals, the All places list (`apps/web-admin/src/app/(app)/credit-lines/PlaceActions.tsx`), through `admin-place-offers-set` (super admins). A note is required to switch one off; each change is an `admin_operator_events` row.
- **A closed place** is refused with 409 `place_closed` before anything is written, and its switches are disabled until it is reopened. The trigger `internal.place_settings_closed_guard` holds the same rule for every writer: no write may turn either override back to false while `places.closed_at` is set ([Closure](../closure/README.md)).
- **While vouchers are off**, every voucher reads "Not available", the buy door refuses `not_available`, and the place earns no commerce points for its vouchers ([The score › Commerce](../discovery/the-score.md#commerce)).
- **While Pay Bill is off**, no bill opens, the owner's Pay Bill row reads **Off by Mesita**, and the guest cannot spend credit there. The credit stays the place's debt.
