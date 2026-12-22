# Onboarding: the claim

Stops 5 and 6 of the owner's path: proving a place is theirs, then landing on it. This file is what the owner sees and does. How the proofs work underneath (the call, the hand check, how long a verification lasts, who decides) is [Verifications](../verifications/README.md); what owner and editor seats mean is [Managers](../managers/README.md).

## Where the claim opens

The claim is `ClaimForm` (`components/claim/`; its code step, the six boxes and Call again, is `CodeStep.tsx`, the hand check's form `ManualStep.tsx`, and the grey panel and buttons they share `claim-ui.tsx`), drawn in two places: a dialog over `/places` (`ClaimDialog`), after Claim or a fresh Add and claim; and the page `/claim/<placeId>` (`src/app/(console)/claim/[placeId]/page.tsx`), for a deep link, for View on a waiting claim and for Claim again. The page sends someone who already runs the place to its Profile and answers 404 for an unknown place.

The screen shows the onboarding strip at step 3, the place's photo, name and address, then one grey panel. Which panel depends on the place.

## The panels

- **Get a call at the place** (the listing has a phone and nobody else runs the place): "We'll call +52 ••• and say a 6-digit code. Be at the place to answer, then type the code here." Button **Call the place**, and a link "Can't answer that phone?" to the hand check.
- **Answer and type the code**: six boxes, Confirm, and a 30-second wait before calling again. The code works for 10 minutes and allows five wrong tries.
- **Mesita checks by hand** (always offered; the only way when the place cannot be called): your name, your role at the place, your WhatsApp number, an optional note, **Send to Mesita**, and "Get a call at the place instead" when a call is possible. A listing with no phone opens straight here. So does a call the server answers `no_phone` or `call_failed`: the form opens by itself with one line saying why ("This place has no phone we can call…" or "We couldn't call this place…"). After `call_failed` the call link stays, since the next try may ring.
- **Someone else runs this place** (another person holds the owner seat): "This place is run on Mesita by" their masked email, **Ask to join**, the same call, after which its owner decides ([Asking to join](../managers/joining-and-handing-over.md#asking-to-join)), and **Report to Mesita**, which opens the hand check with the note filled in.

## Edge Functions

- `business-place-find` with `place_id`: the page's read of one place.
- `business-place-code-call`: rings the place's phone with a code (`_shared/business/place-code-call-start.ts`).
- `business-place-code-check`: checks the typed code and, when right, approves the claim in one SQL function (`_shared/business/place-code-check.ts`).
- `business-verification-request`: sends the hand check.
- `business-verification-decide`: staff approve or reject a hand check from the place's [Admin](admin.md) page.

## Test calls

The `claim_calls_live` flag decides whether the call is real. **Off:** Call the place dials nobody; the panel reads "Type the test code" and "Calls are off while we test", and the code is always 123456, which makes the caller the owner. **On:** the phone gets a real call with a random code and 123456 is refused. While it is off, any Google account can take any unclaimed place with a phone on its listing.

## Outcomes

- **Verified**: "This place is yours on Mesita. Next, look over its profile, then set up how guests prepay at your place." Two buttons: **Open the profile** and **Start selling** (`/places/<id>/payments`, which shows a place that is not yet onboarded its steps). The first approved claim takes the owner seat; a later one asks that owner ("You asked to join").
- **Waiting on Mesita**: "Mesita is checking your claim". A person at Mesita reviews it and writes on WhatsApp, usually within a day; the owner needs to do nothing else. The claim waits on Places with View, and the owner can look for another place meanwhile. Nothing notifies the owner when Mesita decides: the WhatsApp note is written by hand.
- **Rejected or expired**: seen only as a row on Places, with Claim again.

## Refusals

| Code | When | What the owner sees |
|---|---|---|
| `too_many_calls` | only while calls are live: three calls a place and five a person per day; a slot is taken only when the door dials | "No more calls to this place today. Try tomorrow, or ask Mesita to check by hand." |
| `claimed` | someone else holds the owner seat | the panel turns to Someone else runs this place |
| `too_many_requests` | three hand checks a person per day | "You can send three requests a day. Try again tomorrow." |
| wrong code | | the tries left |
| `expired` | the code ran out of time or tries | "This code ended. Call the place again for a new one." |

## Stop 6: the place, after the claim

**Open the profile** goes to `/places/<id>/profile`, inside the place layout, which reads the place once with `business-place-get` (404 for anyone who does not run it and is not staff). The side menu is now the place's navigation ([The console](overview.md)). The only pointer to selling credit is the menu's Payments row, which wears a blue **Activate** box until payments are on and the place is onboarded (MESITA-6729). Nothing on Profile says what to do next; the owner finds Payments in the menu, which is stop 7 in [Onboarding: Payments](onboarding-payments.md).
