# Business onboarding

How a place owner gets from the sign-in page to a guest buying credit at the place, as `apps/web-business` and its Edge Functions stand on `main`.

The path has ten stops. Two of them wait on a person at Mesita (a claim checked by hand, a credit line request) and one waits on Stripe. Stops 1 to 5 show one strip of three steps, Sign in · Find your place · Prove it's yours (`components/claim/OnboardingSteps.tsx`): three equal pills, the current one ink, the done ones grey with a green tick, the next one outlined (the numbers and ticks hide on a phone) (MESITA-6642). Each screen names its next action, and every waiting state says what Mesita does. Every sentence on these screens comes from the business catalogs (en, es-MX, pt-BR). Buttons, menu words and box titles stay in English. After the claim, Set up payments leads to the money steps.

## 1. The landing and sign-in

- **Route:** `/` (`src/app/page.tsx`, the client component `components/auth/Landing.tsx`, which reads `?error` in the browser). Static. A signed-in visitor on `/` is sent by the proxy to `/auth/post-signin`, keeping `next`; post-signin with no user goes to `/auth/signout`. Public, with `/auth/*` and `/api/version`; every other address needs a session (`src/proxy.ts`, `src/lib/supabase/middleware.ts`).
- **Screen:** the phone app's bar (B2), then a black header (Mesita "for places", How it works, Sign in), a photo hero "Money up front. Guests at the table.", the three "How it works" steps, then **Getting started** ("Your place on Mesita in three steps": the three steps of the strip, each with one line on what happens). See how it works scrolls to Getting started. Three buttons, all the same Google sign-in (`GoogleSignInButton`): the header's says Sign in, so it fits at 375 px, and the hero and Getting started buttons say Sign in with Google.
- **Language:** a signed-out page has no identity to read the `business_language` flag from. The landing and the post-sign-in hop use `PublicI18n` (`i18n/I18nProvider.tsx`): they paint English, then take the saved `mesita_business_lang` cookie choice in the browser, so a browser with a saved choice sees English for a moment. The cookie is written only while the flag is on and is kept on these two pages even after the flag is turned off. Without it, they stay English.
- **The owner does:** taps any of the three and picks a Google account. Google's chooser always shows (`prompt=select_account`).
- **Edge Functions:** none. Supabase Auth's Google OAuth.
- **States:** signed out (the landing); already signed in (sent on to `/auth/post-signin`); `?error=oauth_failed` ("Google sign-in didn't finish. Try again."); `?error=google_only` ("Mesita for places signs in with a Google account…"), shown after a non-Google session was ended; a failure to start OAuth shows "Couldn't start Google sign-in. Try again." under the button.
- **Next:** Google, then `/auth/callback`.
- **Deep links:** a signed-out visit to any console address goes to `/?next=<path>` and the path is parked in the `mb_next` cookie for 15 minutes, because the OAuth redirect cannot carry it. This is how the guest app's link to `/claim/<id>` survives sign-in. The link is used once: `/auth/callback` hands it to post-signin as `next` and clears the cookie, and sign-out clears it too; a failed Google sign-in keeps it for the retry.

## 2. Where a new session is sent

- **Routes:** `/auth/callback` (`src/app/auth/callback/route.ts`) exchanges Google's code for the session and goes to `/auth/post-signin` (`src/app/auth/post-signin/page.tsx`); a failed exchange goes to `/?error=oauth_failed`.
- **Screen:** both are redirects. While `/auth/post-signin` reads the identity, it shows the strip at step 2 and "Signing you in… Finding your places on Mesita." (`auth/post-signin/loading.tsx`). Everyone who signs in sees it, including owners on their way to the console.
- **Edge Functions:** `business-identity-get`. Its first call creates the owner's `consumers` row, takes any team invite sent to that Google email (the person lands as an editor), and answers the places they run or asked to run, each `owner`, `pending`, `expired` or `rejected`, plus every feature flag.
- **States and where each goes:** not a Google session (`google_only`) goes to `/auth/signout?error=google_only`, which ends it and returns to `/`. `/auth/signout` ends the session in this browser only (`scope: "local"`) and clears `mb_next`; it acts only on a request the app itself made (`Sec-Fetch-Site` `same-origin` or `none`; without that header, an Origin or Referer on this origin, `src/lib/same-origin.ts`), and any other request gets a plain page "Sign out of Mesita for places?" with a Sign out button that posts back to it and a Stay signed in link, so no other site can sign the owner out; a parked deep link goes there; an identity read that failed goes to `/places`; exactly one place they run goes to that place's Profile, `/places/<id>/profile`; none, several, or only requests go to `/places`.

## 3. Places and Add a place

- **Routes:** `/places` (`src/app/(console)/places/page.tsx`) and `/add` (`src/app/(console)/add/page.tsx`). The console wall (`src/app/(console)/layout.tsx`) asks for the session and the identity on every console page.
- **A new owner** (no place and no request, not staff) is sent from `/places` to `/add`.
- **Add a place** (`/add`): the strip at step 2 and the search (`ClaimSearch`), with no card around it (MESITA-6642): the label **Find your place**, a big ink-outlined round field "The name on Google Maps, e.g. Cuerno Calzada" with a pink Search, the tip under it ("Type its name as Google Maps writes it; add the city if the name is common. A place that isn't on Mesita yet, you add in one tap."), then rows: photo, name over its address, a tag from `sm` ("You run this place" green, "On Mesita" pink, "Not on Mesita yet" grey) and one action (Open, Claim, Add and claim).
- **Places** (`/places`, `PlacesBoard`, MESITA-6642): a pink **Add a place** in the header; an ink **Working on** card (the place the menu works on: photo, name, role, Edit profile), shown only when there is a place to work on, over **Your places**, hairline rows where the working place says **Working on it** (green) instead of Select. It has no search. Staff with no place of their own keep the board, and Your places says where a place shows up.
- **The owner does:** types the place's name as Google Maps has it (two letters start a search, 400 ms after the last key), then taps a row.
- **Edge Functions:** `business-identity-get` (the boxes), `business-place-find` (the search; with nothing typed it lists Mesita places, most reviewed first, when Admin › Discovery's "Show results on an empty query" is on).
- **States of a Your places row**, each with a next action: "You run this place" (Select, Open); "Mesita is checking your claim. We'll write to you on WhatsApp, usually within a day." (View, which opens `/claim/<id>` on its waiting panel); "Your verification ended. Prove it's yours again to keep running it." (Claim again); "Mesita didn't approve this claim.", with "Mesita's note: …" when there is one (Claim again).
- **States of a search row:** a place you run (Open); a place Mesita holds (Claim; "Mesita is checking your claim" or "Your verification ended" when it is yours in that state); a place someone else runs ("Run on Mesita by p•••@domain", button Claimed); a Google listing Mesita does not hold ("Not on Mesita yet", Add and claim); while a search runs, "Looking on Mesita and Google Maps…"; no result ("Google Maps doesn't know that name either. Check the spelling, or add the city."); a failed search shows "The search didn't answer." or the server's sentence, with Try again. At 375 px the Search button is compact.
- **Next:** Open goes to the place's Profile; Claim opens the claim dialog (stop 5); Add and claim opens the add dialog (stop 4); Claim again goes to `/claim/<id>`.

## 4. Adding a place Mesita does not hold

- **Route:** a dialog over `/add` (`AddPlaceDialog`).
- **Screen:** Google's first photo with its credit, the name, category, stars and address, "Not on Mesita yet. Adding it creates its profile from the Google Maps listing. It doesn't make the place yours: you prove that next.", Cancel and Add and claim.
- **The owner does:** confirms it is the right listing.
- **Edge Functions:** `business-place-find` with `preview_place_id` (the preview), `business-place-create` (the add), then `business-place-find` with the new `place_id`.
- **States:** preview loading; preview failed (a plain tile; Add still works); adding ("Adding it to Mesita. This takes a few seconds; then you prove it's yours." and the create steps replace the buttons; the dialog cannot be closed); refused with `account_deleted`; there is no daily add limit; any other refusal shows the server's sentence.
- **Next:** the claim dialog for the new place, with "We added (the place) to Mesita… Now prove it's yours." and an Enriching tag when Enrich started. When the second read fails the app goes to `/claim/<id>?added=1` instead. Adding grants nothing: the place still has to be claimed.

## Payments before and after onboarding

Until the place is onboarded (it has held an approved credit line, `placeOnboarded`), `/places/<id>/payments` shows only the steps: How it works, then stops 7, 8 and 9 as three numbered cards (Connect Stripe, Open the Credit Account, Request your first credit line); after, it shows only the management view, where stop 10 is. There is no Onboard row and `/places/<id>/onboard` redirects to Payments. Docs › Credits, Offers, describes both views.

The path continues in [Business onboarding: the claim and Stripe](business-app-onboarding-claim-and-stripe.md) (stops 5 to 7) and [Business onboarding: credit and offers](business-app-onboarding-credit-and-offers.md) (stops 8 to 10, and the rough spots).
