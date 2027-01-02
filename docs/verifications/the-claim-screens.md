# The claim screens

The claim is one small flow, the same on the web console and the phone: a panel per step over the place's photo, name and address. It offers the call when the listing has a phone, always offers the hand check, and turns into "Someone else runs this place" when another person owns it. How the person reaches it (search, Add, a deep link) is [Business app › Finding and adding a place](../business-app/finding-and-adding-a-place.md) and [Business onboarding: the claim and Stripe](../business-app/onboarding-claim.md).

## Where it lives

- **Web, as a dialog.** `ClaimDialog.tsx` opens over Places from the search's Claim, and after Add and claim. It is a native `<dialog>` (the page behind is inert, Escape closes) with the onboarding steps above, at the third step, "Prove it's yours".
- **Web, as a page.** `/claim/<placeId>` (`apps/web-business/src/app/(console)/claim/[placeId]/page.tsx`) serves deep links, Claim again and View on a waiting request. It answers 404 for an unknown place and sends someone who already runs the place to its Profile (or, with an upgrade flow, to its Premier page).
- **Phone.** `/business/claim/<placeId>` (`apps/mobile/business/src/features/business/screens/claim-screen.tsx`) is the page's twin: "Not found" for an unknown place, the place's Profile for someone who already runs it.
- Both draw one form: `apps/web-business/src/components/claim/ClaimForm.tsx` and `apps/mobile/business/src/features/business/components/claim-form.tsx`. Sentences come from the `claim` catalog (`apps/web-business/src/i18n/locales/claim/`); buttons stay English.

The place comes from `business-place-find` with `place_id`, which returns `phone_on_listing`, `masked_phone` (`+52 ••• ••• 12 34`, `maskPhone`), the caller's own state on it (`mine`: `owner`, `expired`, `pending` or null) and `claimed_by`.

## The steps

The form starts in one of three modes: **Someone else runs this place** when `claimed_by` is set and the caller has no state on the place; otherwise **Get a call at the place** when the listing has a phone; otherwise **Mesita checks by hand**.

1. **Get a call at the place.** "We'll call <masked phone> and say a 6-digit code. Be at the place to answer, then type the code here." One button, Call the place ("Calling…" while it dials). Under it, a quiet link: "Can't answer that phone? Ask Mesita to check".
2. **Answer and type the code.** "We're calling <phone>. The call says six digits twice; they work for 10 minutes." Six code boxes; the check runs by itself when the sixth digit is typed, or on Confirm. A wrong code clears the boxes and shows the server's line with the tries left. "Call again in 30s" counts down, then reads "Didn't get it? Call again". While calls are off Call the place opens the hand check instead (step 3); only for Mesita staff does this step open, reading "Type the test code. Calls are off while we test. Type this code: 123456", with no Call again.
3. **Mesita checks by hand.** "We'll write to you on WhatsApp to confirm, usually within a day." Fields: Your name, Your role at the place ("Owner, chef, director…"), Your WhatsApp number, and an optional note ("Your website, your Instagram…"). A link back, "Get a call at the place instead", appears when a call is possible. What the fields typed survive a trip to the call step and back.

The ends:

- **Verified** (the right code, or the caller already runs the place): "This place is yours on Mesita. Next, look over its profile, then set up how guests prepay at your place." Buttons: Open the profile and Start selling, with **Choose a plan** first when Upgrade started the claim ([Claims from the guest app](from-the-guest-app.md)).
- **Waiting on Mesita** (a request sent, or one already waiting): "Mesita is checking your claim. A person at Mesita reviews it and writes to you on WhatsApp, usually within a day. You don't need to do anything else." The request waits under Yours on Places. One button, Back to Places.

## When the call cannot happen

The form drops to the hand check by itself, with one grey line above the fields, when:

- the listing has no phone, or the server answers 400 `no_phone`: "This place has no phone we can call, so a person at Mesita checks." The link back to the call is hidden.
- the call fails, 502 `call_failed`, from the first call or from Call again, or calls are switched off and the person is not Mesita staff: "We couldn't call this place, so a person at Mesita checks." The link back stays, since the next try may ring.

`too_many_calls` stays on the call step with its red line, "No more calls to this place today. Try tomorrow, or ask Mesita to check by hand.", and the hand-check link under it.

## A place someone else owns

`business-place-find` sets `claimed_by` when another person holds the live owner seat: their Google email masked to its first letter and domain, `p•••@canzeco.com` (`maskEmail` in `_shared/business/place-verification.ts`). The search row then reads "Run on Mesita by <masked email>" and its action says Claimed instead of Claim. In the claim form the panel reads "Someone else runs this place. This place is run on Mesita by <masked email>. If you work here, ask to join: we call the place with a code, then its owner decides. If that isn't your team, tell us." **Ask to join** (when the listing has a phone) makes the call; the right code ends on "You asked to join", which says the owner has 30 days. **Report to Mesita** opens the hand check with the note filled in: "Someone else claimed this place on Mesita, but I run it. Please check." A request already waiting opens on that last panel; one declined or unanswered says so on the first ([Asking to join](../managers/joining-and-handing-over.md#asking-to-join)).

A place claimed while the form was open behaves the same: `business-place-code-call` answers 409 `claimed` and the form switches to that panel.

The hand check itself never says whether someone else runs a place, and an approval on an owned place asks the owner to let the reporter in. To give such a place to someone else, staff revoke the current owner first ([Managers › Changing the team](../managers/changing-the-team.md#mesita-staff-revoke-a-seat)).

## Refusals the form shows

- `too_many_requests`: "You can send three requests a day. Try again tomorrow."
- `too_many_calls`: as above.
- `claimed`: "Someone else already runs this place on Mesita. If that's wrong, report it to Mesita."
- `join_declined`, `join_limit`: "The owner declined your request. You can ask again 30 days after that." and "This place has too many requests this month. Ask Mesita to check."
- `invalid_contact`, a wrong code, an ended code: the server's own sentence ([The call](the-call.md), [The hand check](the-hand-check.md)).
