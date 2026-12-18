# Commerce

Commerce (`/places/<id>/payments`, the menu's Commerce row) is where a place sets up and switches its money products: Stripe, the Commerce agreement and credit lines, the vouchers guests buy, paying the bill through Mesita, and bids. It is configuration only; the money itself and its log are on [Activity](monitor.md). Mesita never bills a place for using the console. Each money system's full story is in its own folder: [Stripe Connect](../stripe-connect/README.md), [Credit lines](../credit-lines/README.md), [Offers](../offers/README.md), [Vouchers](../vouchers/README.md), [Pay bill](../pay-bill/README.md), [Bids](../bids/README.md) and [Credits](../credits/README.md).

## Account and Payments

A row of pills under the header, as Profile and Activity have (MESITA-7230), drawn by `components/shell/CommerceTabs.tsx`; below `md` it is their black select. Two pills, Account and Payments (Pato, 2026-12-17, MESITA-7260); ending the account is a page Account links to. Each has its address, and one file draws them all (`payments/CommercePage.tsx`):

| Pill | Address | Shows |
|---|---|---|
| **Account** | `/payments/setup` | Until the place is onboarded, the three steps (`OnboardingView.tsx`, told step by step in [Onboarding: Commerce](onboarding-payments.md)). After, the accounts those steps opened (`SetupPanel.tsx`) |
| **Payments** | `/payments/manage` | What guests can pay you (`PaymentsPanel.tsx`). Until the place is onboarded the pill wears a padlock and the page is one "Activate Commerce first" panel with a button to Account |
| none | `/payments/terminate` | **Terminate account**, a quiet link at the end of Account once the place signed or guests hold credit; Account stays lit. How ending the account works, what guests hold today, and the button (`TerminateView.tsx`) |

`/places/<id>/payments` alone opens the one the place needs now (`commerceLanding` in `lib/routes.ts`): Account while the place is in its steps or comes back from Stripe, else Payments. So when the owner signs the Commerce agreement, which brings its credit line, the steps swap to the switches without a reload. Any other sub-address is a 404.

**Onboarded** means the place has held a live credit line. It is one-way, and an unreadable state counts as onboarded, so a failed read never hides the switches.

On every sub-page a notice shows Mesita's latest decision on a credit line request until the owner has read it (`CreditDecisionNotice.tsx`, marked read by `business-credit-line-seen`).

## The credit bar

The first thing on Account and on Payments once the place has a live credit line (`CreditBar.tsx`, MESITA-7239; Pato: "tiene que salirte como la barra de crédito"): "MX$136,000 of credit left to sell" in large type, a bar that fills with what guests hold, and "Guests hold MX$44,000 of MX$180,000. It frees up as they spend it." Over the limit it reads "MX$2,000 over your credit line" in red. The numbers are `credit_limit` from `business-payments-get` ([Capacity](../credit-lines/capacity.md)). It is the only place on the page that says what is left.

## Terminate

One card, "Terminate your Commerce account", with three rows: **Everything stops**, **You pay what guests hold** (the amount they hold today, from `credit_limit.outstanding_cents`, when there is any) and **Mesita refunds your guests**. The restaurant refunds nobody itself. Under them, one of (`terminateState` in `lib/commerce-account.ts`):

- **Terminate this Commerce account**, when the server says this person may (`commerce.can_terminate`): the dialog of three steps (`TerminateCommerce.tsx`), what it does, what the place will owe, and a typed word, where it says it cannot be undone.
- "Terminating isn't open yet", with how to stop selling today, while the `commerce_terminate` flag is off. This is what every place with an account reads today.
- "You have no Commerce account yet", when nothing was signed and no guest holds credit.
- "Only the owner can terminate the account", for anyone else while the flag is on.

**An ended account** has no pills: every Commerce address is `CommerceEnded.tsx`, one card with "This Commerce account ended", the date and what the place owes, with the card fee, the total and **Pay** (`PayDebt.tsx`), one line more while it is [in collection](../credit-lines/collection.md), then the payment on its way with the day it arrives, then Nothing is owed ([Pay the debt](../credit-lines/pay-the-debt.md)). All of it reads `commerce` from `business-payments-get`. The whole system is [Terminate a Commerce account](../credit-lines/terminate-a-commerce-account.md).

## Payments and the accounts

Each sub-page is one full-width column (MESITA-6713, restyled on Pato's canvas in MESITA-6781; the numbers are under Activity). **Payments** holds 1 and 3; **Account** holds 2 once the place is onboarded:

1. **Switches** (`SwitchesTable.tsx`, `#prepaid-vouchers`): one table, Payment · Explanation · Mesita fee · On (below `md` one stacked row per payment). Settings only, never money totals. The rows, each with a coloured mark tile and a one-paragraph explanation:
   - **Bill** (black): the guest pays the bill by card in the app; the place receives it in its Stripe account at once, less Stripe's card fee and, once it is charged, Mesita's fee (never on the tip). The `pay_cards` switch; On needs Stripe, and Mesita's own switch (`admin_pay_off`) locks it.
   - **Voucher - Small** +10% and **Voucher - Big** +20% (green, one shared mark): "The guest pays MX$200 now. You receive all of it now, less Stripe's card fee. Mesita's 5% is not charged yet. You owe them MX$220 to spend at your place. The credit never expires." (`offers.explainVoucherNoFee`.) Prices and bonuses are the server's catalog, the same at every place. On needs Stripe and the signed Commerce agreement.
   - **Bid** (blue, only with the `bids` flag): the guest bids a price for a table and pays it up front; the place receives it at once, less Stripe's card fee and, once it is charged, Mesita's fee. Off stops new bids only; a bid already sent can still be accepted.

   The Mesita fee column reads `fee_rates` from `business-payments-get` (bill, voucher and bid basis points; the voucher rate is the place's own when its credit line fixed one), never a number typed in the page: 5% for bills and vouchers, 10% for bids, each taken at the charge ([Mesita's fee](../pricing/mesitas-fee.md)). `fee_charged` (`money_config.collect_fee`, off today) picks each explanation's words: off, the `…NoFee` sentences above; on, what the place receives after the fee, from the catalog's `fee_cents` and `place_cents` (`offers.explainVoucherNet`). Above the table an amber strip says why a switch can't turn on (Connect Stripe, sign the Commerce agreement) and why vouchers that are On aren't selling (no credit line, the line is used up, Mesita paused sales, Stripe stopped charging), or that the place has a new owner, who resumes sales by settling Stripe and signing; each with a link to the row on Account that fixes it. A cash payment still waiting for **Received** (`business-cash-receive`) shows under the table only if one exists; the page has no cash switch.
2. **Accounts** (`AccountsCard.tsx`): one box, its rows in this order: the **Stripe account** (`StripeRow.tsx`, `#stripe-account`: its stage and its button, Connect Stripe, Continue setup, Finish setup or Open Stripe, with Change account beside it once connected; after a handover, Connect my Stripe and Keep this account, [A new owner](../stripe-connect/connect-stripe.md#a-new-owner)), the **Commerce agreement** agreement row (`#loyalty-cards-agreement`), the **Credit line** row (`#credit-lines`) only while it has something to press (an older request to withdraw or accept, or Request more when `credit_requests` is on), and the lines table (the limit is the sum of the live lines, and sales use the oldest line first). There is no Mesita fee card: the fee is taken at each charge, never billed (MESITA-6768).
3. **Activity and payouts** (`ActivityBanner.tsx`, MESITA-6807): a banner with one line and two buttons, **See activity** (Customers, Activity's first sub-page) and **See payouts**. No numbers.

## How the switches behave

Every switch saves at once through `business-payment-set`, one key a call. While it saves it shows pending. A refusal leaves it where it was and shows the server's sentence. An unknown outcome never turns it back by assumption: the page re-reads what the server holds and retries at most once. Off asks first, except Bid. Turning an offer Off stops new credit, never the credit guests already hold.

Only the owner and Mesita staff change anything; the server refuses anyone else and repeats every rule (`needs_stripe`, `needs_contract` and the rest). An editor sees the page with "Only the owner can…" lines in place of the buttons.

## Functions

| Function | Does |
|---|---|
| `business-payments-get` | The page's read: account (refreshed from Stripe), contract, lines, switches, `fee_rates`, `fee_charged`, ledger (with the voucher sums by size) |
| `business-payment-onboarding-start` | Creates the Stripe account, or with `replace` another one, and answers the setup link |
| `business-payment-account-confirm` | The new owner keeps the connected Stripe account |
| `business-payment-dashboard-open` | Opens the Stripe dashboard |
| `business-loyalty-cards-contract-sign` | Signs the Commerce agreement and brings its US$10,000 line |
| `business-credit-line-request`, `-withdraw`, `-accept`, `-seen` | Request (off: `credit_requests`), withdraw, accept an approved line, mark a decision read |
| `business-payment-set` | One switch |
| `business-commerce-terminate` | The owner's preview and end of the Commerce account |
| `business-commerce-debt-start` | Opens the Checkout that pays an ended account's debt; the owner only |
| `business-cash-receive` | Marks a cash payment received |

The page's read and its Stripe account are fresh from Stripe; when they disagree with the layout's older read, the place is asked once more so the menu's "Connect Stripe" dot matches. `/places/<id>/credits` redirects to Account's `#credits-account`, and `/onboard` to this page.
