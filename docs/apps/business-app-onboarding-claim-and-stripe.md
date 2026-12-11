# Business onboarding: the claim and Stripe

Stops 5 to 7 of the owner's path, from the claim to a Stripe account that takes payments. The path and stops 1 to 4 are [Business onboarding](business-app-onboarding.md).

## 5. The claim

- **Routes:** a dialog over `/add` (`ClaimDialog`), or the page `/claim/<placeId>` (`src/app/(console)/claim/[placeId]/page.tsx`) for a deep link and for Claim again. Both draw `ClaimForm`. The page sends someone who already runs the place to its Profile and answers 404 for an unknown place.
- **Screen:** the strip at step 3, the place's photo, name and address, then one grey panel. The page also has a link back to Places. Which panel depends on the place:
  - **Get a call at the place** (the listing has a phone, nobody else runs it): "We'll call +52 ••• and say a 6-digit code. Be at the place to answer.", button Call the place, and a link "Can't answer that phone? Ask Mesita to check".
  - **Answer and type the code:** six boxes, Confirm, "Call again in 30s". The code works for 10 minutes and takes five wrong tries.
  - **Mesita checks by hand** (always offered; the only way when the place can't be called): name, role at the place, WhatsApp number, an optional note, Send to Mesita, and under it "Get a call at the place instead" when a call is possible. A listing with no phone opens here. So does a call the server answers `no_phone` or (only once calls are live) `call_failed`: the form opens by itself with one line above the fields, "This place has no phone we can call, so a person at Mesita checks." or "We couldn't call this place, so a person at Mesita checks." After `no_phone` there is no way back to the call; after `call_failed` the link stays, since the next try may ring.
  - **Someone else runs this place** (someone else holds the owner seat): "This place is run on Mesita by" their masked email, and Report to Mesita, which opens the hand check with the note filled in.
- **Edge Functions:** `business-place-find` (the page's read), `business-place-code-call`, `business-place-code-check`, `business-verification-request`. A person at Mesita decides a hand check with `business-verification-decide`, from the place's Admin page in this app (`/places/<id>/admin`, staff only).
- **States:**
  - **Calls.** The `claim_calls_live` flag decides. Off: Call the place dials nobody, the panel reads "Type the test code… Calls are off while we test. Type 123456", and that code makes the caller the owner, so any Google account can take any unclaimed place that has a phone on its listing. On: the place's phone gets a call with a random code and 123456 is refused.
  - **Verified:** "This place is yours on Mesita. Next, look over its profile, then set up how guests prepay at your place." Two buttons: Open the profile and Set up payments. Set up payments goes to `/places/<id>/payments`, which shows a place that is not yet onboarded the onboarding steps. The first approved claim is the owner; a later one joins as an editor.
  - **Waiting on Mesita:** "Mesita is checking your claim": a person at Mesita reviews it and writes on WhatsApp, usually within a day, and the owner needs to do nothing else. Meanwhile the claim waits under Yours on Places, and the owner can look for another place. The panel has a Back to Places button. The request stays under Yours, with View, until a person decides it. Nothing tells the owner when that happens: neither decision sends a message, and the WhatsApp note is written by hand.
  - **Refused by the server:** `too_many_calls` (only once calls are live: the daily slot is taken only when the door dials; three calls a place, five a person, per day; "No more calls to this place today. Try tomorrow, or ask Mesita to check by hand."), `claimed` (the panel turns to Someone else runs this place), `too_many_requests` (three hand checks a person per day), a wrong code (the tries left), an expired code.
  - **Rejected or expired:** seen only as the Yours row on `/places`.
- **Next:** Open the profile (`/places/<id>/profile`) or Set up payments (stop 7).

## 6. The place, after the claim

- **Route:** `/places/<id>/profile`, inside the place layout (`src/app/(console)/places/[id]/layout.tsx`), which reads the place once with `business-place-get` (404 for anyone who does not run it and is not staff).
- **Screen:** the Profile editor. The side menu is the place's only navigation: Monitor (Customers, Views, Visits, Vouchers, Gifts, Payouts) and Manage (Profile, Premier, Payments, General; Admin for staff). Below 1024 px a top bar's menu button slides the same side menu in (B2).
- **What points to selling credit:** one grey dot on the Payments row while `business-place-get` answers `can_sell: false` (Stripe does not take payments yet). Its words, "Connect Stripe", are a tooltip. Nothing on Profile says credits exist or what to do next.
- **Edge Functions:** `business-place-get`, which also answers `onboarding`: `stripe_ready`, `credit_account_signed`, `has_approved_line`, each true, false, or null when its read failed. They are derived from the rows on every read, never stored (`_shared/business/onboarding-state.ts`).
- **Next:** the owner has to find Payments in the menu.

## 7. Connect Stripe

- **Route:** `/places/<id>/payments`, the menu's **Payments** row. Until the place is onboarded the page shows only the steps (`payments/OnboardingView.tsx`): How it works, a progress strip, then step 1 Connect Stripe (`#onboard-step-1`, the Stripe row `StripeRow.tsx` at `#stripe-account`), step 2 Open the Credit Account and step 3 Request your first credit line. Every lock is the server's (`onboarding` in `business-place-get`).
- **Screen:** the Stripe mark, "Stripe", one grey line, a stage word and one purple button. In the Stripe sandbox a test band heads the page.
- **The owner does:** taps the purple button, fills Stripe's own hosted form (business details, identity, bank account), and comes back.
- **Edge Functions:** `business-payments-get` (the page's read; it also refreshes the stored Stripe account from Stripe), `business-payment-onboarding-start` (creates the place's Stripe Connect account when it has none and answers Stripe's setup link), `business-payment-dashboard-open` (once the account is ready), and `business-place-get` once more when the fresh account charges and the stored state still says it does not.
- **States:** the account is `none` ("Not connected", Connect Stripe), `onboarding` ("Onboarding", "Setup not finished.", Continue setup), `restricted` ("Stripe needs N more things from you." or "Stripe is reviewing your account.", Finish setup) or `ready` ("Payments and payouts on" or "Payouts still being set up", Open Stripe). An account from the other Stripe mode (a test account once payments run live) reads as `none` with `other_mode: true` (`accountView(row, livemode)`): "Not connected", the line "Your Stripe account is a test account and can't take real payments. Connect your live account to sell offers." and Connect Stripe, which makes a live account in its place. A state the console does not know reads as onboarding, with the stage word Onboarding. The stage word is one of Not connected, Onboarding, In review, Connected, Action needed, Payouts paused, Restricted.
- **Back from Stripe:** to the same page with `?stripe=return`. When the account is not ready yet the page says "Stripe is still checking your details. Reload this page in a moment." Nothing polls: the owner reloads. With `?stripe=refresh` (the link expired): "The Stripe setup link expired. Open it again."
- **Waiting on Stripe:** In review and Restricted have no action in Mesita beyond reopening Stripe's form.
- **Refused:** a place in a country Stripe Connect does not take here ("Stripe doesn't take accounts in this place's country yet"); an editor (the button is off; "Only the owner can change offers.").
- **Next:** step 2 on the same page opens once Stripe takes payments; the progress strip names it.
