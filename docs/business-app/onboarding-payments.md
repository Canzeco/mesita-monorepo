# Onboarding: Commerce

Stops 7 to 10 of the owner's path, all on the place's Commerce page: accept the terms (which bring US$10,000 of credit), connect Stripe, then turn on what guests can pay. This file is what the owner sees and does at each step. Each system has its own folder: [Stripe Connect](../stripe-connect/README.md), [Credit lines](../credit-lines/README.md) (the Commerce agreement, the lines and their capacity), [Offers](../offers/README.md) and [Vouchers](../vouchers/README.md). The page as a whole is [Commerce](payments.md).

## The steps view

Until the place is onboarded (it has held a live credit line), Commerce opens on **Account**, which shows only `payments/OnboardingView.tsx`; the Payments pill beside it wears a padlock ([Commerce](payments.md#account-and-payments)). No flag decides it: there is no Onboard tab, and the `/places/<id>/onboard` address redirects to Commerce with Stripe's `?stripe=` mark kept.

The view:

- **The title**: "Three steps, then your payments switch on."
- **One card of three rows:** **1 Accept the terms** (`#onboard-step-1`), **2 Connect Stripe** (`#onboard-step-2`), **3 Turn on Commerce** (`#onboard-step-3`), each its circle, its name and one line. Only the step that wants something now is tinted wine and has the one button (Read and accept; Connect Stripe, Continue setup or Finish setup by Stripe's state). A done step wears a dark tick and says Done. Step 3 never has a button here: once Stripe is ready the credit opens, the place is onboarded and Commerce draws the Switches in place of this view.
- **The terms first** (MESITA-7260): step 1 says what they bring, "They bring US$10,000 of credit for this place to sell.", and adds the amount in the place's currency only when Stripe is already ready, since the rate is the day's when the credit opens. If Stripe is ready and the credit did not open, the page says so and the same button opens it. A request sent under the older steps still reads "Mesita is reviewing your request", then **Accept**.

- **A fourth row, off today:** when the Commerce agreement text in force asks for a guarantor, **Your guarantor signs** sits third and Turn on Commerce moves to four; the title says "Four steps". Its button is **Share link** ([The guarantor](../credit-lines/the-guarantor.md)).

Every lock is the server's: a step's state comes from `onboarding` in `business-place-get`, and the server repeats each lock when the step is tried. A step the server could not read offers nothing. After each action the page asks the server again; it never opens the next step on its own guess. In the Stripe sandbox a test band heads the page. Only the owner acts; an editor or a viewer sees the steps under "Only the owner can connect Stripe or sign. You can see where your place stands."

## 7. Accept the terms

The terms are the Commerce agreement, the place's agreement with Mesita to run credits. **Read and accept** opens them (`payments/AgreementRow.tsx`): the text in a box that scrolls, the credit it brings, the currency the credits run in (for example MXN), "Signing fixes it.", Cancel and **Accept**. Accept stays off until the text was scrolled to its end; then "Do you accept these terms?" with **No** and **Yes, I accept**, which signs. No identity check for now: the full contract and Docusign come later ([Sign the Commerce agreement](../credit-lines/sign-the-commerce-agreement.md)). The record keeps who, when, the version, the text's hash, the IP and the browser. Once the place is onboarded the same agreement is a row of Commerce › Account.

- **Function:** `business-loyalty-cards-contract-sign`. It never asks for Stripe.
- **The row's states:** Signed with its date and **View agreement** (the text as signed, chosen by the signature's stored hash; a hash Mesita no longer holds reads "not available here", never a newer text); a new version ready to sign, which counts as unsigned; New owner.
- **Refused:** `fx_unavailable` and `fx_stale`, only when the terms are already signed and the credit still waits for the day's rate. If the text fails to load, the dialog says "The agreement didn't load." and Accept stays off.

## 8. Connect Stripe

The Stripe row (`payments/StripeRow.tsx`, `#stripe-account`) shows the Stripe mark, one line, a stage word and one purple button. The owner taps it, fills Stripe's own hosted form (business details, identity, bank account) and comes back.

- **Functions:** `business-payments-get` (the page's read, which also refreshes the stored account from Stripe), `business-payment-onboarding-start` (creates the place's Stripe Connect account when it has none and answers Stripe's setup link), `business-payment-dashboard-open` (Open Stripe, once ready).
- **States:** `none` (Not connected, **Connect Stripe**), `onboarding` (Setup not finished, **Continue setup**), `restricted` ("Stripe needs N more things from you." or "Stripe is reviewing your account.", **Finish setup**), `ready` ("Payments and payouts on" or "Payouts still being set up", **Open Stripe**). An account made in the other Stripe mode reads as `none` with a line saying it is a test account that can't take real payments; Connect Stripe then makes a live one. `confirm` (New owner, after a handover): **Connect my Stripe** or **Keep this account** ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)). Once connected, **Change account** sets up another one beside it.
- **Back from Stripe** with `?stripe=return`: if the account is not ready, "Stripe is still checking your details. Reload this page in a moment." Nothing polls. With `?stripe=refresh` the link expired: "The Stripe setup link expired. Open it again."
- **Refused:** a country Stripe Connect does not take here.

## 9. The US$10,000 is live

The terms bring the place's credit line once Stripe is ready: the Commerce page opens it on its first read after that ([What the signature brings](../credit-lines/sign-the-commerce-agreement.md#what-the-signature-brings)). Commerce swaps to Payments with no reload (on `/payments/setup` itself, to the accounts), and the [credit bar](payments.md#the-credit-bar) heads both. Nobody at Mesita decides anything. Asking for more credit is switched off ([the plan](../../future/credit-requests.md)).

## 10. Turn the vouchers on

Now Commerce › Payments shows **Switches** (`#prepaid-vouchers`): Voucher - Small and Voucher - Big are rows of the table, each "The guest pays X now. You owe them Y to spend at your place. The credit never expires.", the bonus as a green chip by its name, Mesita's fee and a switch. The rates are Mesita's and the same at every place.

- **Function:** `business-payment-set` (one key a call), then `business-payments-get`.
- **The owner does:** turns on the vouchers to sell. A switch saves at once; Off asks first.
- **States:** locked until Stripe takes payments and the agreement is signed, with the missing step as a link above the table; On but not selling, with the same strip saying why (Stripe stopped accepting charges, Mesita paused sales, or guests hold credit up to the line).

**Done:** guests see the vouchers on the place and buy. The same table also holds Bill and, with the `bids` flag, Bid; neither is part of onboarding.
