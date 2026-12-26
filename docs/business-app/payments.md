# Payments

Payments (`/places/<id>/payments`, the menu's Payments row) is where a place sets up and switches its money products: Stripe, the Merchant account and the capacity, the vouchers guests buy, paying the bill through Mesita, and bids. It is configuration only; the money itself and its log are on [Activity](monitor.md). Mesita never bills a place for using the console. Each money system's full story is in its own folder: [Stripe Connect](../stripe-connect/README.md), [Capacity](../credit-lines/README.md), [Offers](../offers/README.md), [Vouchers](../vouchers/README.md), [Pay bill](../pay-bill/README.md), [Bids](../bids/README.md) and [Credits](../credits/README.md).

## Account, Sell and Google

Three sub-pages in the one bar inside the header ([The page header](page-header.md)), as Profile and Activity have (MESITA-7230, MESITA-7676). Account and Sell (Pato, 2026-12-17, MESITA-7260; the second was called Payments until MESITA-7557, 2026-12-20: "build it, call it Sell"); ending the account is a page Account links to. Each has its address, and one file draws them all (`payments/CommercePage.tsx`):

| Pill | Address | Shows |
|---|---|---|
| **Account** | `/payments/setup` | Until the place is onboarded, the three steps (`OnboardingView.tsx`, told step by step in [Onboarding: Payments](onboarding-payments.md)). After, the accounts those steps opened (`SetupPanel.tsx`) |
| **Sell** | `/payments/manage` | What guests can buy from you (`PaymentsPanel.tsx`), a setup page, not a dashboard. Until the place is onboarded the pill wears a padlock and the page is one "Activate Payments first" panel with a button to Account |
| **Google** | `/payments/google` | The Offer the place posts on its Google profile, every line ready to copy, and the opens it brought ([Payments › Google](google.md), MESITA-7684). The same padlock and panel as Sell until the place is onboarded |

`/places/<id>/payments` alone opens the one the place needs now (`commerceLanding` in `lib/routes.ts`): Account while the place is in its steps or comes back from Stripe, else Sell. So when the capacity goes live the steps swap to the switches without a reload. Any other sub-address is a 404.

**Onboarded** means the place has held live Prepaid capacity. It is one-way, and an unreadable state counts as onboarded, so a failed read never hides the switches.

On every sub-page a notice shows Mesita's latest decision on a capacity request until the owner has read it (`CreditDecisionNotice.tsx`, marked read by `business-credit-line-seen`).

## The balance bar

The first thing on Account and on Sell (not on Google) once the place has live Prepaid capacity (`CreditBar.tsx`): a card titled **Prepaid capacity** ("How much credit your guests can hold at once."), **Request more** at its right while more can be asked for (it opens Account's row), then "MX$136,000 left to sell" in large type, a bar that fills with what guests hold, and "Prepaid balance: MX$44,000 of MX$180,000. It frees up as guests spend it." Over capacity it reads "MX$2,000 over your Prepaid capacity" in red. The numbers are `credit_limit` from `business-payments-get` ([Capacity](../credit-lines/capacity.md)). It is the only place on the page that says what is left.

## Special

Shown only while the Special gate is on ([Special vouchers](../vouchers/special.md)): the pages send `special: true`, and `business-payments-get` answers a `special` block (`_shared/business/payments-special.ts`).

- **Two capacities** (MESITA-7752). **Mesita Capital**: "How much Mesita can pay you ahead." A second card under the first (`SpecialBar.tsx`) reads "MX$20,733.34 free for a new Mesita Capital purchase". While one paid to a former owner is open, [no figure reveals it](../vouchers/special-payee.md#on-payments). Account has a second row, `#special-capacity`, with its request dialog (`kind: "special"`, no fee row), Withdraw and requests table.
- **Sell.** **Special Small** and **Special Big** sit after Big Voucher while the place has a Mesita Capital purchase or live Mesita Capital. No switch: a pill ("75 left", **Sold out**, **Paused** or **Not selling**) and a line saying why. The explanation names **Your share** and **Mesita's share** of one sale. With no Mesita Capital purchase it says Mesita pays for the credit up front, never that it already paid.
- **Why none sells.** The server decides it once, in `stopped`, from the place's own stop and the guest offer's rule (`specialOfferFrom`), before any count. **Not selling**: a new owner (`owner`) or the guarantor (`guarantor`) has not signed, the place is closing (`closing`), no live Mesita Capital (`no_capacity`), Stripe takes no charges (`stripe`), or Small and Big are both off (`vouchers_off`). **Paused**: Mesita paused voucher sales (`mesita`). An unknown reason reads **Not selling**.

In setup it is step 3's optional row. With no Prepaid capacity a place still sees the setup steps.

## Terminate

It is in Settings, not here (Pato, 2026-12-23, MESITA-7751). Settings › Place has a **Terminate account** row for the owner of an open, signed account. The web opens `/settings/terminate`; `/payments/terminate` redirects there. The phone opens the dialog's steps as a sheet, or says ending isn't open yet.

The web page is one card, "Terminate your Merchant account", with three rows: **Everything stops**, **You pay what guests hold** (the amount they hold today, from `credit_limit.outstanding_cents`, when there is any) and **Mesita refunds your guests**. The restaurant refunds nobody itself. Under them, one of (`terminateState` in `lib/commerce-account.ts`):

- **Terminate this Merchant account**, when the server says this person may (`commerce.can_terminate`): the dialog of three steps (`TerminateCommerce.tsx`), what it does, what the place will owe, and a typed word, where it says it cannot be undone.
- "Terminating isn't open yet", with how to stop selling today, while the `commerce_terminate` flag is off. This is what every place with an account reads today.
- "You have no Merchant account yet", when nothing was signed and no guest holds credit.

**An ended account** has no pills: every Payments address is `CommerceEnded.tsx`, one card with "This Merchant account ended", the date and what the place owes, with the card fee, the total and **Pay** (`PayDebt.tsx`), one line more while it is [in collection](../credit-lines/collection.md), then the payment on its way with the day it arrives, then Nothing is owed ([Pay the debt](../credit-lines/pay-the-debt.md)). All of it reads `commerce` from `business-payments-get`. The whole system is [Terminate a Merchant account](../credit-lines/terminate-a-commerce-account.md).

## Sell and the accounts

Each sub-page is one full-width column (MESITA-6713, restyled on Pato's canvas in MESITA-6781; the numbers are under Activity). **Sell** holds 1, then one footnote: "Turning a voucher off stops new sales only. Guests keep the credit they hold, and you honour it." **Account** holds 2 once the place is onboarded. Sell has no Activity banner (MESITA-7557): the menu's Activity row is the way to the money.

1. **What guests can buy** (`SwitchesTable.tsx`, `#prepaid-vouchers`), with the line "Each switch saves at once. The prices and Mesita's fee are the same at every place.": one table, Product · The guest · Mesita fee · On (below `md` one stacked row per product). Settings only, never money totals. The rows, each with a coloured mark tile and a one-paragraph explanation:
   - **Pay Bill** (black): the guest pays the bill by card in the app; the place receives it in its Stripe account at once, less Stripe's card fee and, once it is charged, Mesita's fee (never on the tip). **It has no switch** (Pato, 2026-12-22, MESITA-7661): the row always shows a grey **Always on** pill with a padlock, and the line "Guests spend their credits by paying the bill, so it stays on while you owe food." The owner never turns it on or off: the server turns `pay_cards` and `cash_payments` on when the place's limit goes live (`putApprovedLimitLive`) and refuses Off for both (`business-payment-set`, 409 `pay_bill_always_on`, MESITA-7557), because a guest's credit is the place's debt and the bill is where they spend it. Only Mesita's own switch (`admin_pay_off`) stops Pay Bill at a place; the pill then reads **Off by Mesita**.
<<<<<<< HEAD
   - **Small Voucher** +10% and **Big Voucher** +20% (green, one shared mark): "The guest pays MX$200 now. You receive all of it now, less Stripe's card fee. Mesita's 5% is not charged yet. You owe them MX$220 to spend at your place. The credit never expires." (`offers.explainVoucherNoFee`.) Prices and bonuses are the server's catalog, the same at every place. On needs Stripe and the signed Merchant account. After setup Small is on and Big is off, and the owner turns Big on here ([Turning offers on](../offers/turning-offers-on.md#the-switches), MESITA-7697). A voucher that is On but not selling (the capacity is full, Mesita paused sales, Stripe stopped charging) shows an amber **Paused** pill beside its switch.
=======
   - **Small Voucher** +5% and **Big Voucher** +10% (green, one shared mark): "The guest pays MX$200 now. You receive all of it now, less Stripe's card fee. Mesita's 5% is not charged yet. You owe them MX$210 to spend at your place. The credit never expires." (`offers.explainVoucherNoFee`.) Prices and bonuses are the server's catalog, the same at every place. On needs Stripe and the signed Merchant account. After setup Small is on and Big is off, and the owner turns Big on here ([Turning offers on](../offers/turning-offers-on.md#the-switches), MESITA-7697). A voucher that is On but not selling (the capacity is full, Mesita paused sales, Stripe stopped charging) shows an amber **Paused** pill beside its switch.
>>>>>>> origin/main
   - **Bid Credits** (blue): while the `bids` flag is off, the row is there with a blue **Coming soon** pill in place of the switch. With the flag on: the guest bids a price for a table and pays it up front; the place receives it at once, less Stripe's card fee and, once it is charged, Mesita's fee. Off stops new bids only; a bid already sent can still be accepted.

   The Mesita fee column reads `fee_rates` from `business-payments-get` (bill, voucher and bid basis points; the same at every place), never a number typed in the page: 5% for bills, vouchers and bids, each taken at the charge ([Mesita's fee](../pricing/mesitas-fee.md)). `fee_charged` (`money_config.collect_fee`, off today) picks each explanation's words: off, the `…NoFee` sentences above; on, what the place receives after the fee, from the catalog's `fee_cents` and `place_cents` (`offers.explainVoucherNet`). Above the table an amber strip says why a switch can't turn on (Connect Stripe, sign the Merchant account) and why vouchers that are On aren't selling (no credit line, the line is used up, Mesita paused sales, Stripe stopped charging), or that the place has a new owner, who resumes sales by settling Stripe and signing; each with a link to the row on Account that fixes it. A cash payment still waiting for **Received** (`business-cash-receive`) shows under the table only if one exists; the page has no cash switch.
2. **Accounts** (`AccountsCard.tsx`): one box, its rows in this order: the **Stripe account** (`StripeRow.tsx`, `#stripe-account`: its stage and its button, Connect Stripe, Continue setup, Finish setup or Open Stripe, with Change account beside it once connected; after a handover, Connect my Stripe and Keep this account, [A new owner](../stripe-connect/connect-stripe.md#a-new-owner)), the **Merchant account** row (`#loyalty-cards-agreement`), the **Prepaid capacity** row (`#credit-lines`: a request waiting with **Withdraw**, an approved limit waiting for Stripe, or **Request more** until it is US$100,000), and the table of requests with their state. There is no Mesita fee card: the fee is taken at each charge, never billed (MESITA-6768).

## How the switches behave

Every switch saves at once through `business-payment-set`, one key a call. While it saves it shows pending. A refusal leaves it where it was and shows the server's sentence. An unknown outcome never turns it back by assumption: the page re-reads what the server holds and retries at most once. Off asks first, except Bid Credits. Pay Bill has no switch. Turning an offer Off stops new credit, never the credit guests already hold.

Only the owner and Mesita staff change anything; the server refuses anyone else and repeats every rule (`needs_stripe`, `needs_contract` and the rest). An editor sees the page with "Only the owner can…" lines in place of the buttons.

## Functions

| Function | Does |
|---|---|
| `business-payments-get` | The page's read: account (refreshed from Stripe), contract, lines, switches, `fee_rates`, `fee_charged`, ledger (with the voucher sums by size), and `special` while its gate is on |
| `business-payment-onboarding-start` | Creates the Stripe account, or with `replace` another one, and answers the setup link |
| `business-payment-account-confirm` | The new owner keeps the connected Stripe account |
| `business-payment-dashboard-open` | Opens the Stripe dashboard |
| `business-loyalty-cards-contract-sign` | Accepts the Merchant account's terms |
| `business-credit-line-request`, `-withdraw`, `-seen` | Request capacity, withdraw the request, mark a decision read |
| `business-payment-set` | One switch |
| `business-commerce-terminate` | The owner's preview and end of the Merchant account |
| `business-commerce-debt-start` | Opens the Checkout that pays an ended account's debt; the owner only |
| `business-cash-receive` | Marks a cash payment received |

The page's read and its Stripe account are fresh from Stripe; when they disagree with the layout's older read, the place is asked once more so the menu's "Connect Stripe" dot matches. `/places/<id>/credits` redirects to Account's `#credits-account`, and `/onboard` to this page.
