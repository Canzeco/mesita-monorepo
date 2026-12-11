# Payments

Payments (`/places/<id>/payments`, the menu's Payments row) is where a place sets up and switches its money products: Stripe, the Credit Account and credit lines, the vouchers guests buy, paying the bill through Mesita, and bids. It is configuration only; the money itself and its log are on [Monitor](monitor.md). Mesita never bills a place for using the console. Each money system's full story is in its own folder: [Stripe Connect](../stripe-connect/README.md), [Credit lines](../credit-lines/README.md), [Offers](../offers/README.md), [Vouchers](../vouchers/README.md), [Pay bill](../pay-bill/README.md), [Bids](../bids/README.md) and [Credits](../credits/README.md).

## Two views

The page (`src/app/(console)/places/[id]/payments/page.tsx`) chooses one of two views on every read:

- **Not onboarded** (the place has never held an approved credit line): only `OnboardingView.tsx`: the title "Three steps, then your payments switch on.", the three onboarding steps, then "Your payments switch on": the Switches table below with every switch locked until step 3 is approved. They are told step by step in [Onboarding: Payments](onboarding-payments.md).
- **Onboarded**: only the management view, below. The switch is one-way, and an unreadable state counts as onboarded so a failed read never hides the switches. When Mesita approves the first line, the steps view swaps to the management view without a reload.

Above either view, a notice shows Mesita's latest decision on a credit line request until the owner has read it (`CreditDecisionNotice.tsx`, marked read by `business-credit-line-seen`).

## The management view

One full-width column with three sections, top to bottom (MESITA-6713, the design canvas's V5):

1. **Switches** (`SwitchesTable.tsx`, `#prepaid-vouchers`): one table, Payment · Explanation · Mesita fee · On. Settings only, never money totals. The rows, each with a coloured mark tile and a one-paragraph explanation:
   - **Bill** (black): the guest pays the bill by card in the app, and the money goes to the place's Stripe account. The `pay_cards` switch; On needs Stripe, and Mesita's own switch (`admin_pay_off`) locks it.
   - **Voucher - Small** +10% and **Voucher - Big** +20% (green, one shared mark): "The guest pays MX$200 now. You owe them MX$220 to spend at your place. The credit never expires." Prices and bonuses are the server's catalog, the same at every place. On needs Stripe and the signed Credit Account.
   - **Bid** (blue, only with the `bids` flag): the guest bids a price for a table and pays it up front. Off stops new bids only; a bid already sent can still be accepted.

   The Mesita fee column reads `fee_rates` from `business-payments-get` (bill, voucher and bid basis points; the voucher rate is the place's own when its credit line fixed one), never a number typed in the page: Free for bills and vouchers, 10% for bids. Above the table an amber strip says why a switch can't turn on (Connect Stripe, sign the Credit Account) and why vouchers that are On aren't selling (no credit line, the line is used up, Mesita paused sales, Stripe stopped charging), each with a link to the Accounts row that fixes it. A cash payment still waiting for **Received** (`business-cash-receive`) shows under the table only if one exists; the page has no cash switch.
2. **Analytics** (`Analytics.tsx`): Day · Week · Month and one table, Payment · Payments · Guests paid · Stripe fee · Mesita fee · You get, with the rows Bill, Voucher - Small, Voucher - Big (and Voucher - Medium only in a period when one was sold) and Bid, then Total. Numbers only. Every amount is the server's ledger ([The fee breakdown](../credits/fee-breakdown.md)); the voucher rows are its sums by size. A payment whose Stripe fee Stripe has not reported yet is counted in a note under the table. A failed ledger read hides only this section.
3. **Accounts** (`AccountsCard.tsx`): one box, its rows in this order: the **Stripe account** (`StripeRow.tsx`, `#stripe-account`: its stage and one button, Connect Stripe, Continue setup, Finish setup or Open Stripe), the **Credit Account** agreement row (`#loyalty-cards-agreement`), the **Credit line** row (`#credit-lines`; the limit is the sum of the live lines, and sales use the oldest line first) with the lines table and the request dialog, then, with the `bid_fee_charge` flag on, the **Mesita fee** row (`MesitaFeeRow.tsx`, `#mesita-fee`): the card Mesita charges once a month for its 10% on accepted bids. **Add card** / **Change card** opens Stripe Checkout in setup mode (`business-fee-card-setup`), which returns with `?fee_card=saved` for `business-fee-card-sync` to store. An unpaid charge pauses the place's bids and the row says so in red.

## How the switches behave

Every switch saves at once through `business-payment-set`, one key a call. While it saves it shows pending. A refusal leaves it where it was and shows the server's sentence. An unknown outcome never turns it back by assumption: the page re-reads what the server holds and retries at most once. Off asks first, except Bid. Turning an offer Off stops new credit, never the credit guests already hold.

Only the owner and Mesita staff change anything; the server refuses anyone else and repeats every rule (`needs_stripe`, `needs_contract` and the rest). An editor sees the page with "Only the owner can…" lines in place of the buttons.

## Functions

| Function | Does |
|---|---|
| `business-payments-get` | The page's read: account (refreshed from Stripe), contract, lines, switches, `fee_rates`, ledger (with the voucher sums by size) |
| `business-payment-onboarding-start` | Creates the Stripe account, answers the setup link |
| `business-payment-dashboard-open` | Opens the Stripe dashboard |
| `business-loyalty-cards-contract-sign` | Signs the Credit Account |
| `business-credit-line-request`, `-withdraw`, `-seen` | Request, withdraw, mark a decision read |
| `business-payment-set` | One switch |
| `business-cash-receive` | Marks a cash payment received |
| `business-fee-card-setup`, `business-fee-card-sync` | The bid fee card |

The page's read and its Stripe account are fresh from Stripe; when they disagree with the layout's older read, the place is asked once more so the menu's "Connect Stripe" dot matches. `/places/<id>/credits` redirects to `#credits-account`, and `/onboard` to this page.
