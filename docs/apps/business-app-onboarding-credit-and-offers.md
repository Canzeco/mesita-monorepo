# Business onboarding: credit and offers

Stops 8 to 10 of the owner's path, from the Credits Agreement to the offers on sale, and the rough spots still open. The path and stops 1 to 4 are [Business onboarding](business-app-onboarding.md).

## 8. Sign the Credits Agreement (the Credit Account)

- **Route:** the same Payments page, step 2 (`#onboard-step-2`, `AgreementRow.tsx`); after onboarding the row lives in the Credit card (`CreditsPanel.tsx`) at `#loyalty-cards-agreement`. `/places/<id>/credits` redirects to `/payments#credits-account`.
- **Screen:** a row "Agreement · Your agreement with Mesita to run credits." with "Not signed" and a Sign button (black once Stripe takes payments, grey before). Sign opens a dialog: the agreement's text, "Your credits run in" the place's own currency (e.g. "MXN (Mexican pesos)"), "Signing fixes it.", Cancel and Agree.
- **The owner does:** reads, taps Agree. One tap is the signature; the record keeps who, when, the version, the text's hash, the IP and the browser.
- **Edge Functions:** `business-payments-get` (the read), `business-loyalty-cards-contract-sign`.
- **States:** Not signed; Signed, with its date and a "View agreement" link that opens the agreement as it was signed (signed date, signer, version and the signed text, from `business-payments-get`'s `contract.signed_by_email` and `contract.signed_text`; the text comes from `LOYALTY_CARDS_SIGNED_TEXTS` in `_shared/business/payments.ts`, keyed by the signature's stored sha256, and a hash it does not hold reads "not available here", never a newer text; no signature, no link); an older version ("A new version is ready to sign.", which reads as unsigned); refused with `needs_stripe` when Stripe does not take payments yet (the server's sentence in a red box at the bottom of the page); an editor cannot sign ("Only the owner can sign or request credit.").
- **Next:** the page reads the server again; step 3's Credit line row changes from "Sign the Credits Agreement first" to "No credit line yet. Request one to start selling vouchers." with a Request button.

## 9. Request a credit line

- **Route:** the same Payments page, step 3 (`#onboard-step-3`; after onboarding the Credit card's row at `#credit-lines`) (`payments/CreditLineRow.tsx`, `CreditLineRequestDialog.tsx`, `CreditLinesTable.tsx`).
- **Screen:** the row "Credit line", one grey line, the room left as its value, one button. Request opens a dialog: the sizes as chips (US\$1,000 · 10,000 · 100,000, the server's catalog), the amount in the place's currency at the day's ECB rate, the questions about the business, Mesita's fee (5% of the price, never the bonus), Read terms, "Signing as" and the owner's name, Cancel and Sign and send.
- **The owner does:** picks a size, answers the questions, taps Sign and send. Sending is a signature: the rate, the fee and the terms are frozen on the request.
- **Edge Functions:** `business-payments-get` (the lines, the limit and the request catalog with `can_request` and `blocked_by`), `business-credit-line-request`, `business-credit-line-withdraw`. Mesita decides in Admin › Places › Credit Lines with `admin-credit-line-decide`.
- **States of the row** (`creditLineCase`, the first that matches): the limit could not be read; the currency is not supported (Contact Mesita); Stripe does not take payments ("Connect Stripe first", a link to the Stripe row); the agreement is not signed ("Sign the Credits Agreement first"); the catalog did not load; **waiting on Mesita** ("US\$10,000 sent 4 Dec · waiting for Mesita", button Withdraw, which asks first in the console's ConfirmDialog); no line (Request; "Last request not approved" after a rejection, with "Reason: …", Mesita's `decision_note`, under it); a live line ("X of Y used · Mesita fee N%", Request more).
- **Refused by the server:** `not_owner`, `stripe_not_charging`, `needs_contract`, `currency_unsupported`, `pending_exists` (one request at a time), `fx_unavailable`, `fx_stale`, `rate_changed` (the dialog shows the new rate), `request_id_conflict`, `amount_not_in_catalog`, `bad_questionnaire` (the question is marked). When the server would refuse, Sign and send is off and the dialog says why.
- **Waiting on Mesita:** there is no time promised. While a request waits the page reads the lines again when the owner returns to the tab and once a minute in view; an approved line swaps the steps for the management view with no reload. The owner's next load after a decision shows the decision notice and a dot on the Payments row ([B2.4 Payments](business-app-payments.md)). An approved line is live at once. A rejected one shows in the lines table as "Not approved" and its date, and the Credit line row prints Mesita's reason under "Last request not approved".
- **Next:** the management view, where the offers are.

## 10. Turn the offers on

- **Route:** `/places/<id>/payments`, now the management view; the Buy Credits card at `#prepaid-vouchers`.
- **Screen:** three rows, Small · Medium · Big (Welcome is gone for the MVP, MESITA-6212), each "Guest pays X, gets Y (+N%)", "Off" or the percent, a switch, and a "?" beside the switch, on or off (`VoucherSplit.tsx`). The "?" opens a dialog showing how one sale divides: one bar labelled in words and amounts ("You MX\$950 · 95%", "Mesita MX\$50 · 5%"), then Guest pays, You receive (N%), Mesita fee (M%), Credits you issue (now, and the bonus after its wait) and Credit line used. The percentages are the place's own fee, from `business-payments-get`'s `fee_bps`, `fee_cents` and `place_cents` (fee.ts's `saleSplit`, the buy's own division); when the fee can't be read the dialog says so. Escape, the backdrop or Close shuts it and focus returns to its "?". No Stripe amount is shown: the footer reads "Tap ? to see Mesita's fee on one sale. Card processing is separate.", because today's accounts pay Stripe's card fee themselves. The rates are Mesita's and the same at every place.
- **The owner does:** turns on the offers to sell. A switch saves at once; Off asks first.
- **Edge Functions:** `business-payment-set` (one key a call), `business-payments-get` (the refetch).
- **States:** a switch is locked until Stripe takes payments and the agreement is signed, with the missing step as a link; refused with `needs_stripe` or `needs_contract`; On but not selling, with a banner saying why: Stripe stopped accepting charges, Mesita paused sales, or guests hold credit up to the limit ("Voucher sales stopped… request a credit line"). The switch does not ask for a credit line: an offer can be On with no line, and then nothing sells.
- **Done:** guests see the offers on the place and buy. The same page holds Visit Checkout (the Pay Bill switch), which is not part of onboarding.

## Rough spots

Still open.

**Dead ends and missing next steps**

- **R1.** The claim's Verified panel points to payments, but a later visit to Profile does not say what comes next. On Profile, the only pointer to money is an unlabeled dot on a menu icon.
- **R3.** A claim checked by hand says what Mesita does and when, but the app sends nothing when Mesita approves or rejects. The owner has to come back and look at the Yours box.
- **R4.** A credit line request waits with no time promised and no message on the decision. While the agreement needs signing again, the Credit line row reads "Sign the Credits Agreement first" and Mesita's reason for a rejection shows only in the lines table.
- **R5.** Back from Stripe with the account still in review, the page asks the owner to reload. Nothing checks again by itself.
- **R6.** An offer can be switched On with no credit line, and then sells nothing.
- **R7.** With one place, every later sign-in lands on Profile, never on the step that is still open.

**No way back**

- **R8.** The add dialog cannot be closed while a place is being added, and an added place stays on Mesita even when the owner never claims it.
- **R9.** The agreement dialog says "Signing fixes it" about the currency, and one tap on Agree signs. There is no review step and no way to undo it.
- **R10.** Sign and send on a credit line is a signature too. A sent request can only be withdrawn and sent again.

**Trust and safety**

- **R11.** While the `claim_calls_live` flag is off the code is always 123456, so any Google account can become the owner of any unclaimed place with a phone on its listing. Turning the flag on (a migration on `app_config.feature_flags`) ends it.
- **R12.** The Sign button on the agreement is live before Stripe is ready; the refusal arrives only after Agree, in a red box at the bottom of the page.
- **R13.** When the agreement's text fails to load the dialog says "Couldn't load the agreement. Reload the page." and Agree still works.

**At 375 px**

- **R17.** The request dialog holds the sizes, the rate, every question, the fee, the terms and the signer in one scrolling box.

**Words**

- **R18.** The names do not match: the agreement is "Agreement", "Credits Agreement" and, in the steps, "Credit Account"; its anchor is still `loyalty-cards-agreement`.
- **R20.** Sign-in, Places and the claim read in English, Spanish and Portuguese, but buttons and box titles stay in English. A first visit with no saved language is always in English.
