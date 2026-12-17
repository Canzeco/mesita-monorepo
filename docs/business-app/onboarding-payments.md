# Onboarding: Commerce

Stops 7 to 10 of the owner's path, all on the place's Commerce page: create the Stripe account, open the Credits account (the Credit Account and a credit line, one signature), then turn payments on. This file is what the owner sees and does at each step. Each system has its own folder: [Stripe Connect](../stripe-connect/README.md), [Credit lines](../credit-lines/README.md) (the Credit Account, the lines and their capacity), [Offers](../offers/README.md) and [Vouchers](../vouchers/README.md). The page as a whole is [Commerce](payments.md).

## The steps view

Until the place is onboarded (it has held an approved credit line), Commerce opens on **Setup**, which shows only `payments/OnboardingView.tsx`; the Payments pill beside it wears a padlock ([Commerce](payments.md#three-sub-pages)). No flag decides it: there is no Onboard tab, and the `/places/<id>/onboard` address redirects to Commerce with Stripe's `?stripe=` mark kept.

The view:

- **The title**: "Three steps, then your payments switch on."
- **One card of three rows:** **1 Create Stripe account** (`#onboard-step-1`), **2 Open your Credits account** (`#onboard-step-2`), **3 Turn on payments** (`#onboard-step-3`), each its circle, its name and one line. Only the step that wants something now is tinted wine and has the one button (Connect Stripe, Continue setup or Finish setup by Stripe's state; Open account, Request again after a refusal, or Accept once Mesita approves a line). A done step wears a dark tick and says Done. While Mesita reviews, step 2 reads "Mesita is reviewing your request" and has no button. Step 3 never has a button here: Mesita's approval makes the place onboarded and Commerce draws the Switches in place of this view.
- **One signature** (MESITA-6736): Open account opens the credit line request dialog (sizes, questions, terms). While the Credit Account is unsigned the dialog also offers it to read, and "Sign and send" signs it first, then sends the request. The server still refuses a request before the signature (`needs_contract`); a failed request after a good signature is sent again alone.

- **A fourth row, off today:** when the Credit Account text in force asks for a guarantor, **Your guarantor signs** sits third and Turn on payments moves to four; the title says "Four steps". Its button is **Share link** ([The guarantor](../credit-lines/the-guarantor.md)).

Every lock is the server's: a step's state comes from `onboarding` in `business-place-get`, and the server repeats each lock when the step is tried. A step the server could not read offers nothing. After each action the page asks the server again; it never opens the next step on its own guess. In the Stripe sandbox a test band heads the page. Only the owner acts; an editor or a viewer sees the steps under "Only the owner can connect Stripe, sign or request credit. You can see where your place stands."

- **A signature alone** (MESITA-7108): when a line is already with Mesita or approved and the Credit Account is unsigned (a new owner, a new version), step 2's one button is **Sign**, never a second request.

## 7. Connect Stripe

The Stripe row (`payments/StripeRow.tsx`, `#stripe-account`) shows the Stripe mark, one line, a stage word and one purple button. The owner taps it, fills Stripe's own hosted form (business details, identity, bank account) and comes back.

- **Functions:** `business-payments-get` (the page's read, which also refreshes the stored account from Stripe), `business-payment-onboarding-start` (creates the place's Stripe Connect account when it has none and answers Stripe's setup link), `business-payment-dashboard-open` (Open Stripe, once ready).
- **States:** `none` (Not connected, **Connect Stripe**), `onboarding` (Setup not finished, **Continue setup**), `restricted` ("Stripe needs N more things from you." or "Stripe is reviewing your account.", **Finish setup**), `ready` ("Payments and payouts on" or "Payouts still being set up", **Open Stripe**). An account made in the other Stripe mode reads as `none` with a line saying it is a test account that can't take real payments; Connect Stripe then makes a live one. `confirm` (New owner, after a handover): **Connect my Stripe** or **Keep this account** ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)). Once connected, **Change account** sets up another one beside it.
- **Back from Stripe** with `?stripe=return`: if the account is not ready, "Stripe is still checking your details. Reload this page in a moment." Nothing polls. With `?stripe=refresh` the link expired: "The Stripe setup link expired. Open it again."
- **Refused:** a country Stripe Connect does not take here.

## 8. Sign the Credit Account

The Credit Account is the place's agreement with Mesita to run credits. The row (`payments/AgreementRow.tsx`) reads "Credit Account · Your agreement with Mesita to run credits." with "Not signed" and **Sign**. Sign opens a dialog with the agreement's text, the currency the place's credits run in (for example MXN), "Signing fixes it.", Cancel and **Agree**. One tap is the signature; the record keeps who, when, the version, the text's hash, the IP and the browser.

- **Function:** `business-loyalty-cards-contract-sign`.
- **States:** Not signed; Signed with its date and **View agreement** (the text as signed, chosen by the signature's stored hash; a hash Mesita no longer holds reads "not available here", never a newer text); a new version ready to sign, which counts as unsigned.
- **Refused:** `needs_stripe` when Stripe does not take payments yet; the refusal shows after Agree. If the text fails to load, the dialog says "The agreement didn't load." and Agree stays off.

## 9. Request a credit line

A credit line is how much guest credit Mesita lets the place carry. The row (`payments/CreditLineRow.tsx`) reads "No credit line yet. Request one to start selling vouchers." with **Request**. The dialog (`CreditLineRequestDialog.tsx`) shows the sizes as chips (US$1,000, US$10,000 and US$100,000, each opened by an approved line of the size below; `CREDIT_LINE_CATALOG_USD_CENTS` in `_shared/business/credit-lines.ts`), the amount in the place's currency at the day's ECB rate (a preview), questions about the business, Mesita's fee on vouchers as the server records it, Read terms, "Sending as" and the owner's name, Cancel and **Send request** (**Sign and send** while the Credit Account is unsigned). A request is not a signature; the amount is fixed when the owner accepts the approved line ([Accept a credit line](../credit-lines/accept-a-credit-line.md)).

- **Functions:** `business-payments-get` (the lines, the limit and the catalog with `can_request` and `blocked_by`), `business-credit-line-request`, `business-credit-line-withdraw`, `business-credit-line-accept`. Mesita decides in Admin › Credit Lines ([Admins](../admins/README.md)).
- **Row states, first match wins:** the limit could not be read; the currency is not supported; Stripe does not take payments ("Connect Stripe first"); the agreement is not signed ("Sign the Credit Account first"); the catalog did not load; approved and waiting for the owner ("Mesita approved US$1,000 · accept it to make it live", **Accept**, which shows the amount at today's rate and asks first); waiting ("US$10,000 sent 4 Dec · waiting for Mesita", **Withdraw**, which asks first); no line (Request, with "Last request not approved" and Mesita's reason after a rejection); a live line ("X of Y used · Mesita fee N%", **Request more**).
- **Refused:** `not_owner`, `stripe_not_charging`, `needs_contract`, `currency_unsupported`, `pending_exists` (one request at a time), `accept_pending` (an approved line waits to be accepted), `request_limit` (the place reached its limit of requests for now), `fx_unavailable`, `fx_stale`, `rate_changed` (the dialog shows the new rate), `terms_changed`, `request_id_conflict`, `amount_not_in_catalog`, `bad_questionnaire` (the question is marked). When the server would refuse, the send button is off and the dialog says why.
- **Waiting:** no time is promised. While a request waits, the page reads the lines again when the owner returns to the tab and once a minute while in view. After a decision the owner sees a notice on Commerce and a dot on its menu row until it is read (`business-credit-line-seen`). An approved line turns step 2's button into **Accept**; once the owner accepts it, the line is live and Commerce swaps to Payments with no reload (on `/payments/setup` itself, to the accounts).

## 10. Turn the vouchers on

Now Commerce › Payments shows **Switches** (`#prepaid-vouchers`): Voucher - Small and Voucher - Big are rows of the table, each "The guest pays X now. You owe them Y to spend at your place. The credit never expires.", the bonus as a green chip by its name, Mesita's fee and a switch. The rates are Mesita's and the same at every place.

- **Function:** `business-payment-set` (one key a call), then `business-payments-get`.
- **The owner does:** turns on the vouchers to sell. A switch saves at once; Off asks first.
- **States:** locked until Stripe takes payments and the agreement is signed, with the missing step as a link above the table; On but not selling, with the same strip saying why (Stripe stopped accepting charges, Mesita paused sales, or guests hold credit up to the line).

**Done:** guests see the vouchers on the place and buy. The same table also holds Bill and, with the `bids` flag, Bid; neither is part of onboarding.
