# Business onboarding

How a place owner gets from the sign-in page to a guest buying credit at the place, as `apps/web-business` and its Edge Functions stand on `main`. Read from the code. Stops 1 to 5, from sign-in to the claim, follow the MESITA-5769 design.

> **Stops 7 to 10 lag the code (checked 2026-12-07, MESITA-6334).** Offers and Credit are one Payments page since MESITA-6275 (`/credits` opens Payments at Credit); Buy Credits has three tiles, Small · Medium · Big; the menu is B2's side menu, not an icon rail.

The path has ten stops. Two of them wait on a person at Mesita (a claim checked by hand, a credit line request) and one waits on Stripe. Stops 1 to 5 show one strip of three steps, Sign in · Find your place · Prove it's yours (`components/claim/OnboardingSteps.tsx`), with the current step marked. Each screen names its next action, and every waiting state says what Mesita does. Every sentence on these screens comes from the business catalogs (en, es-MX, pt-BR). Buttons, menu words and box titles stay in English. After the claim, Set up payments leads to the money steps.

## 1. The landing and sign-in

- **Route:** `/` (`src/app/page.tsx`, the client component `components/auth/Landing.tsx`, which reads `?error` in the browser). Static. A signed-in visitor on `/` is sent by the proxy to `/auth/post-signin`, keeping `next`; post-signin with no user goes to `/auth/signout`. Public, with `/auth/*` and `/api/version`; every other address needs a session (`src/proxy.ts`, `src/lib/supabase/middleware.ts`).
- **Screen:** a black header (Mesita "for places", How it works, Sign in), a photo hero "Money up front. Guests at the table.", the three "How it works" steps, then **Getting started** ("Your place on Mesita in three steps": the three steps of the strip, each with one line on what happens). See how it works scrolls to Getting started. Three buttons, all the same Google sign-in (`GoogleSignInButton`): the header's says Sign in, so it fits at 375 px, and the hero and Getting started buttons say Sign in with Google.
- **Language:** a signed-out page has no identity to read the `business_language` flag from. The landing and the post-sign-in hop use `PublicI18n` (`i18n/I18nProvider.tsx`): they paint English, then take the saved `mesita_business_lang` cookie choice in the browser, so a browser with a saved choice sees English for a moment. The cookie is written only while the flag is on and is kept on these two pages even after the flag is turned off. Without it, they stay English.
- **The owner does:** taps any of the three and picks a Google account. Google's chooser always shows (`prompt=select_account`).
- **Edge Functions:** none. Supabase Auth's Google OAuth.
- **States:** signed out (the landing); already signed in (sent on to `/auth/post-signin`); `?error=oauth_failed` ("Google sign-in didn't finish. Try again."); `?error=google_only` ("Mesita for places signs in with a Google account…"), shown after a non-Google session was ended; a failure to start OAuth shows "Couldn't start Google sign-in. Try again." under the button.
- **Next:** Google, then `/auth/callback`.
- **Deep links:** a signed-out visit to any console address goes to `/?next=<path>` and the path is parked in the `mb_next` cookie for 15 minutes, because the OAuth redirect cannot carry it. This is how the guest app's link to `/claim/<id>` survives sign-in. The link is used once (MESITA-6035): `/auth/callback` hands it to post-signin as `next` and clears the cookie, and sign-out clears it too; a failed Google sign-in keeps it for the retry.

## 2. Where a new session is sent

- **Routes:** `/auth/callback` (`src/app/auth/callback/route.ts`) exchanges Google's code for the session and goes to `/auth/post-signin` (`src/app/auth/post-signin/page.tsx`); a failed exchange goes to `/?error=oauth_failed`.
- **Screen:** both are redirects. While `/auth/post-signin` reads the identity, it shows the strip at step 2 and "Signing you in… Finding your places on Mesita." (`auth/post-signin/loading.tsx`). Everyone who signs in sees it, including owners on their way to the console.
- **Edge Functions:** `business-identity-get`. Its first call creates the owner's `consumers` row, takes any team invite sent to that Google email (the person lands as an editor), and answers the places they run or asked to run, each `owner`, `pending`, `expired` or `rejected`, plus every feature flag.
- **States and where each goes:** not a Google session (`google_only`) goes to `/auth/signout?error=google_only`, which ends it and returns to `/`. `/auth/signout` ends the session in this browser only (`scope: "local"`) and clears `mb_next`; it acts only on a request the app itself made (`Sec-Fetch-Site` `same-origin` or `none`; without that header, an Origin or Referer on this origin, `src/lib/same-origin.ts`), and any other request gets a plain page "Sign out of Mesita for places?" with a Sign out button that posts back to it and a Stay signed in link (MESITA-6035, no logout CSRF); a parked deep link goes there; an identity read that failed goes to `/places`; exactly one place they run goes to that place's Profile, `/places/<id>/profile`; none, several, or only requests go to `/places`.

## 3. Places

- **Route:** `/places` (`src/app/(console)/places/page.tsx`). The console wall (`src/app/(console)/layout.tsx`) asks for the session and the identity on every console page.
- **Screen, new owner** (no place and no request, not staff): the strip at step 2 and only the search, titled **Find your place** ("Type its name as Google Maps writes it; add the city if the name is common. A place that isn't on Mesita yet, you add in one tap.").
- **Screen, everyone else:** title Places, then up to three boxes. Left column: **Selected** (the place the menu works on), shown only when there is a place to select, over **Yours** (`PlacesBoard`). Right column: **All** (`ClaimSearch`), a search field "The name on Google Maps, e.g. Cuerno Calzada" over a list. Under 1024 px the columns stack. Staff with no place of their own keep the board, and Yours says where a place shows up.
- **The owner does:** types the place's name as Google Maps has it (two letters start a search, 400 ms after the last key), then taps a row.
- **Edge Functions:** `business-identity-get` (the boxes), `business-place-find` (the search; with nothing typed it lists Mesita places, most reviewed first, when Admin › Discovery's "Show results on an empty query" is on).
- **States of a Yours row**, each with a next action: "You run this place" (Select, Open); "Mesita is checking your claim. We'll write to you on WhatsApp, usually within a day." (View, which opens `/claim/<id>` on its waiting panel); "Your verification ended. Prove it's yours again to keep running it." (Claim again); "Mesita didn't approve this claim.", with "Mesita's note: …" when there is one (Claim again).
- **States of an All row:** a place you run (Open); a place Mesita holds (Claim; "Your request is in review" or "Your verification ended" when it is yours in that state); a place someone else runs ("Claimed by p•••@domain", button Claimed); a Google listing Mesita does not hold ("Not on Mesita yet", Add and claim); while a search runs, "Looking on Mesita and Google Maps…"; no result ("Google Maps doesn't know that name either. Check the spelling, or add the city."); a failed search shows "The search didn't answer." or the server's sentence, with Try again. At 375 px the Search button is compact.
- **Next:** Open goes to the place's Profile; Claim opens the claim dialog (stop 5); Add and claim opens the add dialog (stop 4); Claim again goes to `/claim/<id>`.

## 4. Adding a place Mesita does not hold

- **Route:** a dialog over `/places` (`AddPlaceDialog`).
- **Screen:** Google's first photo with its credit, the name, category, stars and address, "Not on Mesita yet. Adding it creates its profile from the Google Maps listing. It doesn't make the place yours: you prove that next.", Cancel and Add and claim.
- **The owner does:** confirms it is the right listing.
- **Edge Functions:** `business-place-find` with `preview_place_id` (the preview), `business-place-create` (the add), then `business-place-find` with the new `place_id`.
- **States:** preview loading; preview failed (a plain tile; Add still works); adding ("Adding it to Mesita. This takes a few seconds; then you prove it's yours." and the create steps replace the buttons; the dialog cannot be closed); refused with `account_deleted` (there is no daily add limit, MESITA-6308); any other refusal shows the server's sentence.
- **Next:** the claim dialog for the new place, with "We added (the place) to Mesita… Now prove it's yours." and an Enriching tag when Enrich started. When the second read fails the app goes to `/claim/<id>?added=1` instead. Adding grants nothing: the place still has to be claimed.

## 5. The claim

- **Routes:** a dialog over `/places` (`ClaimDialog`), or the page `/claim/<placeId>` (`src/app/(console)/claim/[placeId]/page.tsx`) for a deep link and for Claim again. Both draw `ClaimForm`. The page sends someone who already runs the place to its Profile and answers 404 for an unknown place.
- **Screen:** the strip at step 3, the place's photo, name and address, then one grey panel. The page also has a link back to Places. Which panel depends on the place:
  - **Get a call at the place** (the listing has a phone, nobody else runs it): "We'll call +52 ••• and say a 6-digit code. Be at the place to answer.", button Call the place, and a link "Can't answer that phone? Ask Mesita to check".
  - **Answer and type the code:** six boxes, Confirm, "Call again in 30s". The code works for 10 minutes and takes five wrong tries.
  - **Mesita checks by hand** (always offered; the only way when the place can't be called): name, role at the place, WhatsApp number, an optional note, Send to Mesita, and under it "Get a call at the place instead" when a call is possible. A listing with no phone opens here. So does a call the server answers `no_phone` or (only once calls are live) `call_failed`: the form opens by itself with one line above the fields, "This place has no phone we can call, so a person at Mesita checks." or "We couldn't call this place, so a person at Mesita checks." After `no_phone` there is no way back to the call; after `call_failed` the link stays, since the next try may ring.
  - **Already claimed** (someone else holds the owner seat): their masked email and Report to Mesita, which opens the hand check with the note filled in.
- **Edge Functions:** `business-place-find` (the page's read), `business-place-code-call`, `business-place-code-check`, `business-verification-request`. A person at Mesita decides a hand check with `business-verification-decide`, from the place's Admin page in this app (`/places/<id>/admin`, staff only).
- **States:**
  - **Calls.** The `claim_calls_live` flag decides (MESITA-5688). Off: Call the place dials nobody, the panel reads "Type the test code… Calls are off while we test. Type 123456", and that code makes the caller the owner, so any Google account can take any unclaimed place that has a phone on its listing. On: the place's phone gets a call with a random code and 123456 is refused.
  - **Verified:** "This place is yours on Mesita. Next, look over its profile, then set up how guests prepay at your place." Two buttons: Open the profile and Set up payments. Set up payments goes to `/places/<id>/payments`, which sends a place that is not yet onboarded to Onboard while `genesis_onboard` is on. The first approved claim is the owner; a later one joins as an editor.
  - **Waiting on Mesita:** "Mesita is checking your claim": a person at Mesita reviews it and writes on WhatsApp, usually within a day, and the owner needs to do nothing else. Meanwhile the claim waits under Yours on Places, and the owner can look for another place. The panel has a Back to Places button. The request stays under Yours, with View, until a person decides it. Nothing tells the owner when that happens: neither decision sends a message, and the WhatsApp note is written by hand.
  - **Refused by the server:** `too_many_calls` (only once calls are live: the daily slot is taken only when the door dials; three calls a place, five a person, per day; "No more calls to this place today. Try tomorrow, or ask Mesita to check by hand."), `claimed` (the panel turns to Already claimed), `too_many_requests` (three hand checks a person per day), a wrong code (the tries left), an expired code.
  - **Rejected or expired:** seen only as the Yours row on `/places`.
- **Next:** Open the profile (`/places/<id>/profile`) or Set up payments (stop 7, or Onboard).

## 6. The place, after the claim

- **Route:** `/places/<id>/profile`, inside the place layout (`src/app/(console)/places/[id]/layout.tsx`), which reads the place once with `business-place-get` (404 for anyone who does not run it and is not staff).
- **Screen:** the Profile editor. The side menu is the place's only navigation: Monitor (Customers, Views, Visits, Vouchers, Gifts, Payouts) and Manage (Profile, Premier, Offers, Credit, General; Admin for staff). Under 1024 px the menu is a 64 px rail of icons with no labels.
- **What points to selling credit:** one grey dot on the Offers row while `business-place-get` answers `can_sell: false` (Stripe does not take payments yet). Its words, "Connect Stripe", are a tooltip. Nothing on Profile says credits exist or what to do next.
- **Edge Functions:** `business-place-get`, which also answers `onboarding`: `stripe_ready`, `credit_account_signed`, `has_approved_line`, each true, false, or null when its read failed. They are derived from the rows on every read, never stored (`_shared/business/onboarding-state.ts`).
- **Next:** the owner has to find Offers in the menu.

## 7. Connect Stripe

- **Route:** `/places/<id>/payments`, the page the menu calls **Offers** (`payments/page.tsx`, `PaymentsPanel.tsx`, `StripeRow.tsx`). The Stripe card is first, at `#stripe-account`.
- **Screen:** the Stripe mark, "Stripe", one grey line, a stage word and one purple button. Under it the Credit shortcut card, the Offers card and Visit Checkout. In the Stripe sandbox a test band heads the page.
- **The owner does:** taps the purple button, fills Stripe's own hosted form (business details, identity, bank account), and comes back.
- **Edge Functions:** `business-payments-get` (the page's read; it also refreshes the stored Stripe account from Stripe), `business-payment-onboarding-start` (creates the place's Stripe Connect account when it has none and answers Stripe's setup link), `business-payment-dashboard-open` (once the account is ready), and `business-place-get` once more when the fresh account charges and the stored state still says it does not.
- **States:** the account is `none` ("Not connected", Connect Stripe), `onboarding` ("Onboarding", "Setup not finished.", Continue setup), `restricted` ("Stripe needs N more things from you." or "Stripe is reviewing your account.", Finish setup) or `ready` ("Payments and payouts on" or "Payouts still being set up", Open Stripe). An account from the other Stripe mode (a test account once payments run live, MESITA-6246) reads as `none` with `other_mode: true` (`accountView(row, livemode)`): "Not connected", the line "Your Stripe account is a test account and can't take real payments. Connect your live account to sell offers." and Connect Stripe, which makes a live account in its place. Before, such an account read Connected while every voucher was unsellable. A state the console does not know reads as onboarding, with the stage word Onboarding. The stage word is one of Not connected, Onboarding, In review, Connected, Action needed, Payouts paused, Restricted.
- **Back from Stripe:** to the same page with `?stripe=return`. When the account is not ready yet the page says "Stripe is still checking your details. Reload this page in a moment." Nothing polls: the owner reloads. With `?stripe=refresh` (the link expired): "The Stripe setup link expired. Open it again."
- **Waiting on Stripe:** In review and Restricted have no action in Mesita beyond reopening Stripe's form.
- **Refused:** a place in a country Stripe Connect does not take here ("Stripe doesn't take accounts in this place's country yet"); an editor (the button is off; "Only the owner can change offers.").
- **Next:** nothing sends the owner on. The Credit shortcut card on the same page reads "No credit line yet · Agreement not signed" with a grey Open button to `/places/<id>/credits`, and the Offers card reads "Sign the Credits Agreement first", a link to the same page.

## 8. Sign the Credits Agreement (the Credit Account)

- **Route:** `/places/<id>/credits`, the page the menu calls **Credit** (`credits/page.tsx`, `CreditsPanel.tsx`, `AgreementRow.tsx`). The row is at `#loyalty-cards-agreement`.
- **Screen:** a row "Agreement · Your agreement with Mesita to run credits." with "Not signed" and a Sign button (black once Stripe takes payments, grey before). Sign opens a dialog: the agreement's text, "Your credits run in" the place's own currency (e.g. "MXN (Mexican pesos)"), "Signing fixes it.", Cancel and Agree.
- **The owner does:** reads, taps Agree. One tap is the signature; the record keeps who, when, the version, the text's hash, the IP and the browser.
- **Edge Functions:** `business-payments-get` (the read), `business-loyalty-cards-contract-sign`.
- **States:** Not signed; Signed, with its date and a "View agreement" link that opens the agreement as it was signed (signed date, signer, version and the signed text, from `business-payments-get`'s `contract.signed_by_email` and `contract.signed_text`; the text comes from `LOYALTY_CARDS_SIGNED_TEXTS` in `_shared/business/payments.ts`, keyed by the signature's stored sha256, and a hash it does not hold reads "not available here", never a newer text; no signature, no link; Onboard shows no link); an older version ("A new version is ready to sign.", which reads as unsigned); refused with `needs_stripe` when Stripe does not take payments yet (the server's sentence in a red box at the bottom of the page); an editor cannot sign ("Only the owner can sign or request credit.").
- **Next:** nothing moves; the Credit line row under it changes from "Sign the Credits Agreement first" to "No credit line yet. Request one to start selling vouchers." with a Request button.

## 9. Request a credit line

- **Route:** the same Credit page, the row at `#credit-lines` (`payments/CreditLineRow.tsx`, `CreditLineRequestDialog.tsx`, `CreditLinesTable.tsx`).
- **Screen:** the row "Credit line", one grey line, the room left as its value, one button. Request opens a dialog: the sizes as chips (US\$1,000 · 10,000 · 100,000, the server's catalog), the amount in the place's currency at the day's ECB rate, the questions about the business, Mesita's fee range, Read terms, "Signing as" and the owner's name, Cancel and Sign and send.
- **The owner does:** picks a size, answers the questions, taps Sign and send. Sending is a signature: the rate, the fee range and the terms are frozen on the request.
- **Edge Functions:** `business-payments-get` (the lines, the limit and the request catalog with `can_request` and `blocked_by`), `business-credit-line-request`, `business-credit-line-withdraw`. Mesita decides in Admin › Manage › Credit lines with `admin-credit-line-decide`.
- **States of the row** (`creditLineCase`, the first that matches): the limit could not be read; the currency is not supported (Contact Mesita); Stripe does not take payments ("Connect Stripe first", a link to Offers); the agreement is not signed ("Sign the Credits Agreement first"); the catalog did not load; **waiting on Mesita** ("US\$10,000 sent 4 Dec · waiting for Mesita", button Withdraw, which asks first in the console's ConfirmDialog); no line (Request; "Last request not approved" after a rejection, with "Reason: …", Mesita's `decision_note`, under it); a live line ("X of Y used · Mesita fee N%", Request more).
- **Refused by the server:** `not_owner`, `stripe_not_charging`, `needs_contract`, `currency_unsupported`, `pending_exists` (one request at a time), `fx_unavailable`, `fx_stale`, `rate_changed` (the dialog shows the new rate), `request_id_conflict`, `amount_not_in_catalog`, `bad_questionnaire` (the question is marked). When the server would refuse, Sign and send is off and the dialog says why.
- **Waiting on Mesita:** there is no time promised and no message when Mesita decides. The owner comes back and looks. An approved line is live at once. A rejected one shows in the lines table as "Not approved" and its date, and the Credit line row prints Mesita's reason under "Last request not approved".
- **Next:** nothing sends the owner back to Offers.

## 10. Turn the offers on

- **Route:** `/places/<id>/payments` again, the Offers card at `#prepaid-vouchers`.
- **Screen:** four rows, Welcome · Small · Medium · Big, each "Guest pays X, gets Y (+N%)", "Off" or the percent, a switch, and a "?" beside the switch, on or off (`VoucherSplit.tsx`). The "?" opens a dialog showing how one sale divides: one bar labelled in words and amounts ("You MX\$950 · 95%", "Mesita MX\$50 · 5%"), then Guest pays, You receive (N%), Mesita fee (M%), Credits you issue (now, and the bonus after its wait) and Credit line used. The percentages are the place's own fee, from `business-payments-get`'s `fee_bps`, `fee_cents` and `place_cents` (fee.ts's `saleSplit`, the buy's own division); when the fee can't be read the dialog says so. Escape, the backdrop or Close shuts it and focus returns to its "?". No Stripe amount is shown: the footer reads "Tap ? to see Mesita's fee on one sale. Card processing is separate.", because today's accounts pay Stripe's card fee themselves. The rates are Mesita's and the same at every place.
- **The owner does:** turns on the offers to sell. A switch saves at once; Off asks first.
- **Edge Functions:** `business-payment-set` (one key a call), `business-payments-get` (the refetch).
- **States:** a switch is locked until Stripe takes payments and the agreement is signed, with the missing step as a link; refused with `needs_stripe` or `needs_contract`; On but not selling, with a banner saying why: Stripe stopped accepting charges, Mesita paused sales, or guests hold credit up to the limit ("Voucher sales stopped… request a credit line"). The switch does not ask for a credit line: an offer can be On with no line, and then nothing sells.
- **Done:** guests see the offers on the place and buy. The same page holds Visit Checkout (the Pay Bill switch), which is not part of onboarding.

## What `genesis_onboard` changes

The flag lives in Admin › Configurations › Flags (`_shared/core/flags.ts`); `business-identity-get` sends its state on every console page.

- **Off (today):** the path is stops 7 to 10 across two pages, Offers and Credit, as above. The menu has no Onboard row and `/places/<id>/onboard` answers 404 (`placeTabFromPathname` and the page both read the flag).
- **On:** until the place is onboarded, Manage lists **Onboard** in place of Offers and Credit, and `/places/<id>/onboard` (`onboard/page.tsx`, `OnboardPanel.tsx`) shows stops 7, 8 and 9 as three numbered cards on one screen: 1 Connect Stripe, 2 Open the Credit Account, 3 Request your first credit line. Each card's head carries its state: Done, To do, Locked, Couldn't check, Waiting on Mesita (a request waits for Mesita) or Not approved (with "Mesita's reason: …" under the card and Request to send another). A card that is locked or couldn't be checked shows no row. The rows and dialogs are the same components Offers and Credit draw, calling the same Edge Functions; the locks come from `business-place-get`'s `onboarding` (`src/lib/onboarding.ts`). Stripe returns to Onboard, not Offers. After a signature the page asks the server again before it opens step 3. A place is onboarded once it has ever held an approved credit line, ended or not (`placeOnboarded`, `ever_approved_line`); the gate is one-way, and the menu knows it from the first frame through the place list of `business-identity-get`. A read the server could not answer counts as onboarded, so a failed read never hides Offers and Credit. Until then `/places/<id>/payments` and `/places/<id>/credits` redirect to Onboard, and the Connect Stripe dot sits on the Onboard row. After, the menu lists Offers and Credit and no Onboard, and `/places/<id>/onboard` redirects to Offers; stop 10 opens only then. The card "You're set up… Turn on the offers you want guests to buy.", with Open Offers, shows only for a place that holds an approved line while its Stripe account does not charge.
- **What the flag does not change:** sign-in, Places, the claim and the Profile landing (stops 1 to 6); what Offers and Credit show once the place is onboarded; stop 10, which stays on Offers; the Edge Functions' rules, which are the same with the flag on or off: the menu rows and the redirects are the app's.

## Rough spots

Still open.

**Dead ends and missing next steps**

- **R1.** The claim's Verified panel points to payments, but a later visit to Profile does not say what comes next. On Profile, the only pointer to money is an unlabeled dot on a menu icon.
- **R2.** Stops 7 to 10 are on two pages in the order Offers, Credit, Credit, Offers, and no step sends the owner to the next one. The Credit shortcut on Offers is a grey "Open" button.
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

- **R11.** While the `claim_calls_live` flag is off the code is always 123456, so any Google account can become the owner of any unclaimed place with a phone on its listing. Turning the flag on in Admin › feature flags ends it.
- **R12.** The Sign button on the agreement is live before Stripe is ready; the refusal arrives only after Agree, in a red box at the bottom of the page.
- **R13.** When the agreement's text fails to load the dialog says "Couldn't load the agreement. Reload the page." and Agree still works.

**At 375 px**

- **R14.** The menu is a fixed 64 px rail of icons without labels, which leaves the page 311 px. Offers is a tag, Credit a gauge, and "Connect Stripe" is a dot.
- **R17.** The request dialog holds the sizes, the rate, every question, the fee, the terms and the signer in one scrolling box.

**Words**

- **R18.** The names do not match: the menu says Offers for `/places/<id>/payments`, while `/places/<id>/money`, a page with no menu row, is titled Payments; the agreement is "Agreement", "Credits Agreement" and, on Onboard, "Credit Account"; its anchor is still `loyalty-cards-agreement`.
- **R20.** Sign-in, Places and the claim read in English, Spanish and Portuguese, but buttons and box titles stay in English. A first visit with no saved language is always in English.
