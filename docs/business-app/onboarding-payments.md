# Onboarding: Payments

Stops 7 to 10 of the owner's path, all on the place's Payments page: sign the Commerce agreement, connect Stripe, request capacity (Mesita approves it), then choose what guests can buy (Small is on from the start, Big is the owner's to turn on). This file is what the owner sees and does at each step. Each system has its own folder: [Stripe Connect](../stripe-connect/README.md), [Capacity](../credit-lines/README.md) (the Commerce account, the limit and its capacity), [Offers](../offers/README.md) and [Vouchers](../vouchers/README.md). The page as a whole is [Payments](payments.md).

## The steps view

Until the place is onboarded (it has held live Prepaid capacity), Payments opens on **Account**, which shows only `payments/OnboardingView.tsx`; the Sell pill beside it wears a padlock ([Payments](payments.md#account-sell-and-google)). No flag decides it: there is no Onboard tab, and the `/places/<id>/onboard` address redirects to Payments with Stripe's `?stripe=` mark kept.

One card of three rows, each its circle, its name and one line (Pato, 2026-12-22, MESITA-7661; four rows until then):

1. **Sign agreement**, always first: "Your place's contract with Mesita. You pick your currency in it." It names no amount: the agreement is the legal frame, without numbers (Pato, 2026-12-22, MESITA-7656). It may give a number as an example, never as the place's own figure. Every figure of the place, its capacity first, is asked for apart in step 3, so a capacity changes without signing again.
2. **Connect Stripe**.
3. **Request capacity**. Steps 2 and 3 open together, in either order. It opens to two rows (Pato, 2026-12-23, MESITA-7752), the same row Account draws after setup (`payments/CreditLineRow.tsx`), each with its own request:
   - **Prepaid capacity**, "How much credit your guests can hold at once.": required.
   - **Future Sales capacity**, "How much Mesita can pay you ahead.": marked Optional, and there only while the [Special gate](../vouchers/special.md) is on.

   A row not asked for has **Request**; asked for, "US$1,000 requested …, waiting for Mesita" with **Withdraw**; approved, its amount (it says so while it waits for Stripe), with **Request more** once live. Not approved, it shows Mesita's reason and Request again. The step is Done once Prepaid capacity is live. Future Sales capacity never blocks it and never makes it Done. Mesita's approval is part of this step, not a row of its own.

A step the owner can do now is tinted wine with its button; a done step wears a dark tick and says Done. When Prepaid capacity goes live, Payments draws the Switches in place of this view.

**A fourth row, off today:** when the Commerce account terms in force ask for a guarantor, **Your guarantor signs** joins the card, with **Share link** ([The guarantor](../credit-lines/the-guarantor.md)).

Every lock is the server's: a step's state comes from `onboarding` in `business-place-get`, and the server repeats each lock when the step is tried. A step the server could not read offers nothing. After each action the page asks the server again; it never opens the next step on its own guess. In the Stripe sandbox a test band heads the page. Only the owner acts; an editor or a viewer sees the steps under "Only the owner can sign the agreement, connect Stripe or request a limit. You can see where your place stands."

## 7. Sign the Commerce agreement

The Commerce agreement is the place's contract with Mesita to sell prepaid balance; it opens the Commerce account. **Read and sign** opens it (`payments/AgreementRow.tsx`), a dialog titled **Commerce agreement**: the text in a box that scrolls, then the restaurant's currency to pick (MXN, USD or CAD, fixed once signed: [The currency](../credit-lines/sign-the-commerce-account.md#the-currency)), then Cancel and **Sign** under a rule. Sign stays off until the text was scrolled to its end and a currency is picked; then one question with **No** and **Yes, I sign**, which signs. No identity check for now: the full contract and Docusign come later ([Sign the Commerce agreement](../credit-lines/sign-the-commerce-account.md)). The record keeps who, when, the version, the text's hash, the IP and the browser. Once the place is onboarded the same agreement is a row of Payments › Account, **Commerce agreement** with **View agreement**.

- **Function:** `business-loyalty-cards-contract-sign`. It never asks for Stripe.
- **The row's states:** Signed with its date and **View agreement** (the text as signed, chosen by the signature's stored hash; a hash Mesita no longer holds reads "not available here", never a newer text); a new version ready to sign, which counts as unsigned; New owner.
- If the text fails to load, the dialog says "The agreement didn't load." and Sign stays off.

## 8. Connect Stripe

The Stripe row (`payments/StripeRow.tsx`, `#stripe-account`) shows the Stripe mark, one line, a stage word and one purple button. The owner taps it, fills Stripe's own hosted form (business details, identity, bank account) and comes back.

- **Functions:** `business-payments-get` (the page's read, which also refreshes the stored account from Stripe), `business-payment-onboarding-start` (creates the place's Stripe Connect account when it has none and answers Stripe's setup link), `business-payment-dashboard-open` (Open Stripe, once ready).
- **States:** `none` (Not connected, **Connect Stripe**), `onboarding` (Setup not finished, **Continue setup**), `restricted` ("Stripe needs N more things from you." or "Stripe is reviewing your account.", **Finish setup**), `ready` ("Payments and payouts on" or "Payouts still being set up", **Open Stripe**). An account made in the other Stripe mode reads as `none` with a line saying it is a test account that can't take real payments; Connect Stripe then makes a live one. `confirm` (New owner, after a handover): **Connect my Stripe** or **Keep this account** ([A new owner](../stripe-connect/connect-stripe.md#a-new-owner)). Once connected, **Change account** sets up another one beside it.
- **Back from Stripe** with `?stripe=return`: if the account is not ready, "Stripe is still checking your details. Reload this page in a moment." Nothing polls. With `?stripe=refresh` the link expired: "The Stripe setup link expired. Open it again."
- **Refused:** a country Stripe Connect does not take here.

## 9. Request capacity

**Request** opens one dialog, titled **Request Prepaid capacity** or **Request Future Sales capacity** (`payments/CreditLineRequestDialog.tsx`, MESITA-7561): one card a size, US$1,000 or US$10,000 large with about how much that is in the place's currency under it, a size that opens later as a line below, then two rows, the rate (fixed the day the capacity goes live) and Mesita's fee (not on Future Sales capacity), and one sentence, "Sending as … accepts the Prepaid capacity terms", whose last words open the terms. One button sends and accepts them. The rules are in [Request a balance limit](../credit-lines/request-a-credit-line.md).

- **Function:** `business-credit-line-request`.
- **Then Mesita decides**, on Admin › Approvals; the owner gets one email. The capacity is live once it is approved and Stripe takes payments, whichever comes last, with nothing more to press.
- **Later**, each row on Account offers **Request more**. The [balance bar](payments.md#the-balance-bar) heads both pages from then on.

## 10. Choose the vouchers

Now Payments › Sell shows **What guests can buy** (`#prepaid-vouchers`): Small Voucher and Big Voucher are rows of the table, each "The guest pays X now. You owe them Y to spend at your place. The credit never expires.", the bonus as a green chip by its name, Mesita's fee and a switch. The rates are Mesita's and the same at every place. **Small is already on and Big is off** (Pato, 2026-12-22, MESITA-7697): the server turns Small on the moment the first Prepaid capacity goes live, so setup ends with something on sale and no large debt the owner did not choose ([Turning offers on](../offers/turning-offers-on.md#the-switches)).

- **Function:** `business-payment-set` (one key a call), then `business-payments-get`.
- **The owner does:** nothing to start selling Small; turns Big on when they want it, or Small off. A switch saves at once; Off asks first.
- **States:** locked until Stripe takes payments and the agreement is signed, with the missing step as a link above the table; On but not selling, with the same strip saying why (Stripe stopped accepting charges, Mesita paused sales, or guests hold balance up to the limit).

**Done:** guests see the vouchers that are on at the place and buy. The same table also holds Pay Bill, which has no switch and reads **Always on** ([Payments](payments.md#sell-and-the-accounts)), and, with the `bids` flag, Bid; neither is part of onboarding.
