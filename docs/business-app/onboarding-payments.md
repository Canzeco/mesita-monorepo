# Onboarding: Payments

Stops 7 to 10 of the owner's path, all on the place's Payments page: connect Stripe, sign the Credit Account, request a credit line, then turn the vouchers on. This file is what the owner sees and does at each step. Each system has its own folder: [Stripe Connect](../stripe-connect/README.md), [Credit lines](../credit-lines/README.md) (the Credit Account, the lines and their capacity), [Offers](../offers/README.md) and [Vouchers](../vouchers/README.md). The page as a whole is [Payments](payments.md).

## The steps view

Until the place is onboarded (it has held an approved credit line), `/places/<id>/payments` shows only `payments/OnboardingView.tsx`:

- **How it works**: one plum card (`--brand-pink-950` `#47071f`, white words, 22px corners), the same on the phone app's Payments (`features/business/payments/onboarding-view.tsx`). The eyebrow Buy Credits, a title and one line saying what Buy Credits is; the vouchers from the server's catalog (bonus, price, credit) as white tiles with 18px corners; then one closing line: Mesita's fee in bold, why the bonus waits, and that credits are not refundable. Every number is read from the server; a number it did not send is not said.
- **A progress strip** that names the one next action.
- **Step 1 Connect Stripe** (`#onboard-step-1`), **step 2 Open the Credit Account** (`#onboard-step-2`) and **step 3 Request your first credit line** (`#onboard-step-3`). They are the same row components the management view draws. The step that wants something now wears an ink border; a locked step is one quiet line saying what opens it.

Every lock is the server's: a step's state comes from `onboarding` in `business-place-get`, and the server repeats each lock when the step is tried. A step the server could not read offers nothing. After each action the page asks the server again; it never opens the next step on its own guess. In the Stripe sandbox a test band heads the page. Only the owner acts; an editor sees the steps with "Only the owner can sign or request credit."

## 7. Connect Stripe

The Stripe row (`payments/StripeRow.tsx`, `#stripe-account`) shows the Stripe mark, one line, a stage word and one purple button. The owner taps it, fills Stripe's own hosted form (business details, identity, bank account) and comes back.

- **Functions:** `business-payments-get` (the page's read, which also refreshes the stored account from Stripe), `business-payment-onboarding-start` (creates the place's Stripe Connect account when it has none and answers Stripe's setup link), `business-payment-dashboard-open` (Open Stripe, once ready).
- **States:** `none` (Not connected, **Connect Stripe**), `onboarding` (Setup not finished, **Continue setup**), `restricted` ("Stripe needs N more things from you." or "Stripe is reviewing your account.", **Finish setup**), `ready` ("Payments and payouts on" or "Payouts still being set up", **Open Stripe**). An account made in the other Stripe mode reads as `none` with a line saying it is a test account that can't take real payments; Connect Stripe then makes a live one.
- **Back from Stripe** with `?stripe=return`: if the account is not ready, "Stripe is still checking your details. Reload this page in a moment." Nothing polls. With `?stripe=refresh` the link expired: "The Stripe setup link expired. Open it again."
- **Refused:** a country Stripe Connect does not take here.

## 8. Sign the Credit Account

The Credit Account is the place's agreement with Mesita to run credits. The row (`payments/AgreementRow.tsx`) reads "Credit Account · Your agreement with Mesita to run credits." with "Not signed" and **Sign**. Sign opens a dialog with the agreement's text, the currency the place's credits run in (for example MXN), "Signing fixes it.", Cancel and **Agree**. One tap is the signature; the record keeps who, when, the version, the text's hash, the IP and the browser.

- **Function:** `business-loyalty-cards-contract-sign`.
- **States:** Not signed; Signed with its date and **View agreement** (the text as signed, chosen by the signature's stored hash; a hash Mesita no longer holds reads "not available here", never a newer text); a new version ready to sign, which counts as unsigned.
- **Refused:** `needs_stripe` when Stripe does not take payments yet; the refusal shows after Agree. If the text fails to load, the dialog says "The agreement didn't load." and Agree stays off.

## 9. Request a credit line

A credit line is how much guest credit Mesita lets the place carry. The row (`payments/CreditLineRow.tsx`) reads "No credit line yet. Request one to start selling vouchers." with **Request**. The dialog (`CreditLineRequestDialog.tsx`) shows the sizes as chips (US$1,000 and US$10,000, `CREDIT_LINE_CATALOG_USD_CENTS` in `_shared/business/credit-lines.ts`), the amount in the place's currency at the day's ECB rate, questions about the business, Mesita's fee on vouchers as the server records it, Read terms, "Signing as" and the owner's name, Cancel and **Sign and send**. Sending is a signature: the rate, the fee and the terms are frozen on the request.

- **Functions:** `business-payments-get` (the lines, the limit and the catalog with `can_request` and `blocked_by`), `business-credit-line-request`, `business-credit-line-withdraw`. Mesita decides in Admin › Credit Lines ([Admins](../admins/README.md)).
- **Row states, first match wins:** the limit could not be read; the currency is not supported; Stripe does not take payments ("Connect Stripe first"); the agreement is not signed ("Sign the Credit Account first"); the catalog did not load; waiting ("US$10,000 sent 4 Dec · waiting for Mesita", **Withdraw**, which asks first); no line (Request, with "Last request not approved" and Mesita's reason after a rejection); a live line ("X of Y used · Mesita fee N%", **Request more**).
- **Refused:** `not_owner`, `stripe_not_charging`, `needs_contract`, `currency_unsupported`, `pending_exists` (one request at a time), `request_limit` (the place reached its limit of requests for now), `fx_unavailable`, `fx_stale`, `rate_changed` (the dialog shows the new rate), `terms_changed`, `request_id_conflict`, `amount_not_in_catalog`, `bad_questionnaire` (the question is marked). When the server would refuse, Sign and send is off and the dialog says why.
- **Waiting:** no time is promised. While a request waits, the page reads the lines again when the owner returns to the tab and once a minute while in view. When Mesita approves, the page swaps to the management view with no reload. After a decision the owner sees a notice on Payments and a dot on its menu row until it is read (`business-credit-line-seen`). An approved line is live at once.

## 10. Turn the vouchers on

Now the management view shows **Buy Credits** (`#prepaid-vouchers`): Small and Big as two tiles, each "Guest pays X, gets Y (+N%)", a switch and a **?** that opens how one sale divides (`VoucherSplit.tsx`): guest pays, you receive, Mesita's fee, the credits issued now and after the bonus wait, and the credit line used, all from the server. The rates are Mesita's and the same at every place.

- **Function:** `business-payment-set` (one key a call), then `business-payments-get`.
- **The owner does:** turns on the vouchers to sell. A switch saves at once; Off asks first.
- **States:** locked until Stripe takes payments and the agreement is signed, with the missing step as a link; On but not selling, with a banner saying why (Stripe stopped accepting charges, Mesita paused sales, or guests hold credit up to the line).

**Done:** guests see the vouchers on the place and buy. The same page also holds Pay Bill and, with the `bids` flag, Bids; neither is part of onboarding.
