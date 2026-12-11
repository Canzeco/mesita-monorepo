# Payments

Payments (`/places/<id>/payments`, the menu's Payments row) is where a place sets up and switches its money products: Stripe, the Credit Account and credit lines, the vouchers guests buy, paying the bill through Mesita, and bids. It is configuration only; the money itself and its log are on [Monitor](monitor.md). Mesita never bills a place for using the console. Each money system's full story is in its own folder: [Stripe Connect](../stripe-connect/README.md), [Credit lines](../credit-lines/README.md), [Offers](../offers/README.md), [Vouchers](../vouchers/README.md), [Pay bill](../pay-bill/README.md), [Bids](../bids/README.md) and [Credits](../credits/README.md).

## Two views

The page (`src/app/(console)/places/[id]/payments/page.tsx`) chooses one of two views on every read:

- **Not onboarded** (the place has never held an approved credit line): only `OnboardingView.tsx`: the How it works card (one plum card, white words, 22px corners), then the three onboarding steps. They are told step by step in [Onboarding: Payments](onboarding-payments.md).
- **Onboarded**: only the management view, below. The switch is one-way, and an unreadable state counts as onboarded so a failed read never hides the switches. When Mesita approves the first line, the steps view swaps to the management view without a reload.

Above either view, a notice shows Mesita's latest decision on a credit line request until the owner has read it (`CreditDecisionNotice.tsx`, marked read by `business-credit-line-seen`).

## The management view

One full-width column, top to bottom:

1. **The fee breakdown** (`FeeLedger.tsx`): Day · Week · Month, a headline line ("MX$0 Mesita fee on N of M payments this week") with what the place got, a period table (Bills, Vouchers, Bids, then Total: Payments · Sales · Stripe fee · Mesita fee · You get), three explainer lines, then **Every payment** with All · Bills · Vouchers · Bids. Bills and vouchers carry no Mesita fee; a bid carries 10% of what the guest paid; the place pays Stripe's fee on every charge. Stripe's fee is the one Stripe reported, "—" until it has. A free Mesita fee is a green "MX$0 · Free" box. A failed ledger read hides only this card. Mesita's fee is [Pricing](../pricing/README.md).
2. **Stripe** (`StripeRow.tsx`, `#stripe-account`): the place's Stripe Connect account, its stage and one button (Connect Stripe, Continue setup, Finish setup or Open Stripe). Under it, with the `bid_fee_charge` flag on, the **Mesita fee row** (`MesitaFeeRow.tsx`): the card Mesita charges once a month for its 10% on accepted bids. **Add card** / **Change card** opens Stripe Checkout in setup mode (`business-fee-card-setup`), which returns with `?fee_card=saved` for `business-fee-card-sync` to store. An unpaid charge pauses the place's bids and the row says so in red.
3. **Credit** (`CreditsPanel.tsx`, `#credits-account`): a disclosure, open while setup is unfinished. It holds the Credit Account agreement row (`#loyalty-cards-agreement`), the Credit line row (`#credit-lines`; the limit is the sum of the live lines, and sales use the oldest line first), the lines table and the request dialog.
4. **Buy Credits** (`#prepaid-vouchers`): the vouchers, Small and Big, as two tiles, each with its switch, a "?" that shows how one sale divides (`VoucherSplit.tsx`), and its sum. The amounts and bonuses are Mesita's and the same at every place. A voucher that is On but not selling shows a banner saying why: Stripe stopped charging, Mesita paused sales, or guests hold credit up to the line.
5. **Pay Bill** (`#visit-checkout`): the owner's switch under Mesita's own (`admin_pay_off`); the Mesita Payments row (`pay_cards`: guests pay the bill by card through Mesita, and On needs Stripe); then cash payments waiting for the owner's **Received** (`business-cash-receive`).
6. **Bids** (`BidsCard.tsx`, `#bids`, only with the `bids` flag): the **Take bids** switch (on by default), where bid notifications go, and that every bid is accepted by hand. Off stops new bids only; a bid already sent can still be accepted.

## How the switches behave

Every switch saves at once through `business-payment-set`, one key a call. While it saves it shows pending. A refusal leaves it where it was and shows the server's sentence. An unknown outcome never turns it back by assumption: the page re-reads what the server holds and retries at most once. Off asks first, except Take bids. Turning an offer Off stops new credit, never the credit guests already hold.

Only the owner and Mesita staff change anything; the server refuses anyone else and repeats every rule (`needs_stripe`, `needs_contract` and the rest). An editor sees the page with "Only the owner can…" lines in place of the buttons.

## Functions

| Function | Does |
|---|---|
| `business-payments-get` | The page's read: account (refreshed from Stripe), contract, lines, offers, fee, ledger |
| `business-payment-onboarding-start` | Creates the Stripe account, answers the setup link |
| `business-payment-dashboard-open` | Opens the Stripe dashboard |
| `business-loyalty-cards-contract-sign` | Signs the Credit Account |
| `business-credit-line-request`, `-withdraw`, `-seen` | Request, withdraw, mark a decision read |
| `business-payment-set` | One switch |
| `business-cash-receive` | Marks a cash payment received |
| `business-fee-card-setup`, `business-fee-card-sync` | The bid fee card |

The page's read and its Stripe account are fresh from Stripe; when they disagree with the layout's older read, the place is asked once more so the menu's "Connect Stripe" dot matches. `/places/<id>/credits` redirects to `#credits-account`, and `/onboard` to this page.
