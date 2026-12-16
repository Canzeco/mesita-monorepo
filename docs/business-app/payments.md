# Commerce

Commerce (`/places/<id>/payments`, the menu's Commerce row) is where a place sets up and switches its money products: Stripe, the Credit Account and credit lines, the vouchers guests buy, paying the bill through Mesita, and bids. It is configuration only; the money itself and its log are on [Activity](monitor.md). Mesita never bills a place for using the console. Each money system's full story is in its own folder: [Stripe Connect](../stripe-connect/README.md), [Credit lines](../credit-lines/README.md), [Offers](../offers/README.md), [Vouchers](../vouchers/README.md), [Pay bill](../pay-bill/README.md), [Bids](../bids/README.md) and [Credits](../credits/README.md).

## Two views

The page (`src/app/(console)/places/[id]/payments/page.tsx`) chooses one of two views on every read:

- **Not onboarded** (the place has never held an approved credit line its owner accepted): only `OnboardingView.tsx`: one card, "Three steps, then your payments switch on.", with a row per step: its circle, title and one line; the step to do now is tinted wine and has the one button, a done step says Done. They are told step by step in [Onboarding: Commerce](onboarding-payments.md).
- **Onboarded**: only the management view, below. The switch is one-way, and an unreadable state counts as onboarded so a failed read never hides the switches. When the owner accepts the first line Mesita approved, the steps view swaps to the management view without a reload.

A place whose Commerce account ended shows neither: `CommerceEnded.tsx` is the whole page, one card with "This Commerce account ended", the date and what the place owes, with the card fee, the total and **Pay** (`PayDebt.tsx`), one line more while it is [in collection](../credit-lines/collection.md), then the payment on its way with the day it arrives, then Nothing is owed ([Pay the debt](../credit-lines/pay-the-debt.md)). While the `commerce_terminate` flag is on, the owner sees a quiet **Terminate** at the bottom of either view (`TerminateCommerce.tsx`): one dialog of three steps, what it does, what the place will owe, and a typed word, where it says it cannot be undone ([Terminate a Commerce account](../credit-lines/terminate-a-commerce-account.md)). Both read `commerce` from `business-payments-get`.

Above either view, a notice shows Mesita's latest decision on a credit line request until the owner has read it (`CreditDecisionNotice.tsx`, marked read by `business-credit-line-seen`).

## The management view

One full-width column, top to bottom (MESITA-6713, restyled on Pato's canvas in MESITA-6781; the numbers are under Activity):

1. **Switches** (`SwitchesTable.tsx`, `#prepaid-vouchers`): one table, Payment · Explanation · Mesita fee · On (below `md` one stacked row per payment). Settings only, never money totals. The rows, each with a coloured mark tile and a one-paragraph explanation:
   - **Bill** (black): the guest pays the bill by card in the app; the place receives it in its Stripe account at once, after Mesita's fee (never on the tip), and Mesita pays the card fee. The `pay_cards` switch; On needs Stripe, and Mesita's own switch (`admin_pay_off`) locks it.
   - **Voucher - Small** +10% and **Voucher - Big** +20% (green, one shared mark): "The guest pays MX$200 now. You receive MX$190 now, after Mesita's 5% (MX$10). Mesita pays the card fee. You owe them MX$220 to spend at your place. The credit never expires." (`offers.explainVoucherNet`, from the catalog's `fee_cents` and `place_cents`; without them, the sentence without the split.) Prices and bonuses are the server's catalog, the same at every place. On needs Stripe and the signed Credit Account.
   - **Bid** (blue, only with the `bids` flag): the guest bids a price for a table and pays it up front; the place receives it at once, after Mesita's fee, and Mesita pays the card fee. Off stops new bids only; a bid already sent can still be accepted.

   The Mesita fee column reads `fee_rates` from `business-payments-get` (bill, voucher and bid basis points; the voucher rate is the place's own when its credit line fixed one), never a number typed in the page: 5% for bills and vouchers, 10% for bids, each taken at the charge ([Mesita's fee](../pricing/mesitas-fee.md)). Above the table an amber strip says why a switch can't turn on (Connect Stripe, sign the Credit Account) and why vouchers that are On aren't selling (no credit line, the line is used up, Mesita paused sales, Stripe stopped charging), or that the place has a new owner, who resumes sales by settling Stripe and signing; each with a link to the Accounts row that fixes it. A cash payment still waiting for **Received** (`business-cash-receive`) shows under the table only if one exists; the page has no cash switch.
2. **Accounts** (`AccountsCard.tsx`): one box, its rows in this order: the **Stripe account** (`StripeRow.tsx`, `#stripe-account`: its stage and its button, Connect Stripe, Continue setup, Finish setup or Open Stripe, with Change account beside it once connected; after a handover, Connect my Stripe and Keep this account, [A new owner](../stripe-connect/connect-stripe.md#a-new-owner)), the **Credit Account** agreement row (`#loyalty-cards-agreement`), the **Credit line** row (`#credit-lines`; the limit is the sum of the live lines, and sales use the oldest line first) with the lines table and the request dialog. There is no Mesita fee card: the fee is taken at each charge, never billed (MESITA-6768).
3. **Activity and payouts** (`ActivityBanner.tsx`, MESITA-6807): a banner with one line and two buttons, **See activity** (Customers, Activity's first sub-page) and **See payouts**. No numbers.

## How the switches behave

Every switch saves at once through `business-payment-set`, one key a call. While it saves it shows pending. A refusal leaves it where it was and shows the server's sentence. An unknown outcome never turns it back by assumption: the page re-reads what the server holds and retries at most once. Off asks first, except Bid. Turning an offer Off stops new credit, never the credit guests already hold.

Only the owner and Mesita staff change anything; the server refuses anyone else and repeats every rule (`needs_stripe`, `needs_contract` and the rest). An editor sees the page with "Only the owner can…" lines in place of the buttons.

## Functions

| Function | Does |
|---|---|
| `business-payments-get` | The page's read: account (refreshed from Stripe), contract, lines, switches, `fee_rates`, ledger (with the voucher sums by size) |
| `business-payment-onboarding-start` | Creates the Stripe account, or with `replace` another one, and answers the setup link |
| `business-payment-account-confirm` | The new owner keeps the connected Stripe account |
| `business-payment-dashboard-open` | Opens the Stripe dashboard |
| `business-loyalty-cards-contract-sign` | Signs the Credit Account |
| `business-credit-line-request`, `-withdraw`, `-accept`, `-seen` | Request, withdraw, accept an approved line, mark a decision read |
| `business-payment-set` | One switch |
| `business-commerce-terminate` | The owner's preview and end of the Commerce account |
| `business-commerce-debt-start` | Opens the Checkout that pays an ended account's debt; the owner only |
| `business-cash-receive` | Marks a cash payment received |

The page's read and its Stripe account are fresh from Stripe; when they disagree with the layout's older read, the place is asked once more so the menu's "Connect Stripe" dot matches. `/places/<id>/credits` redirects to `#credits-account`, and `/onboard` to this page.
