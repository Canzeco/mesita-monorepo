# Sign-in

Mesita Business signs in with Google only, owners and Mesita staff alike. This file covers the sign-in page, the Google round trip, where a new session is sent, deep links, sign-out and the Account page. Guest sign-in (Apple, Google or a phone code) is a different system: [Sign-in](../sign-in/README.md).

## Google only

Every `business-*` Edge Function takes only an account with a Google identity under its own email and no password identity (`isBusinessGoogleAccount` in `_shared/core/auth-super-admin.ts`). Anything else gets 403 `google_only`, and the console signs that session out. The first sign-in creates the person's `consumers` row (an owner is a guest account too), with no phone. On the phone app, a guest signed in with Apple or a phone number links Google to the same account before entering Business ([Mobile app](../mobile-app/README.md)).

## The sign-in page

`/` (`src/app/page.tsx`, drawing `components/auth/SignIn.tsx`) is static and is the sign-in only, no landing (MESITA-6857, Pato 2026-12-13: "business.mesita.ai should not have landing. its a direct sign page"; the landing with its hero, How it works and Getting started is gone). It shows the phone app's bar, then two halves (Pato, 2026-12-18, MESITA-7396). The left is a restaurant owner's photo (`public/signin.webp`, the guest web's For Businesses photo) with "More customers. Prepaid sales." and one line over it. The right is the sign-in: the Mesita mark, "Mesita Business" with the Beta tag, "Sign in to manage your place.", the sign-in error if any, the Google button (`GoogleSignInButton`), "Google accounts only", and Terms and Privacy at the foot. Under 1024px the photo is a band about a third of the screen tall, over the sign-in. Google's account chooser always shows (`prompt=select_account`).

A signed-in visitor on `/` is sent to `/auth/post-signin`. Errors come back as `?error=`: `oauth_failed` ("Google sign-in didn't finish. Try again.") or `google_only` ("Mesita Business signs in with a Google account. Sign in with Google to continue."). A failure to start sign-in shows "Couldn't start Google sign-in. Try again." under the button.

**Language before sign-in.** A signed-out page has no identity to read the `business_language` flag from. The sign-in page and the sign-in hop paint English, then switch in the browser to the language saved in the `mesita_business_lang` cookie (`PublicI18n` in `i18n/I18nProvider.tsx`). The cookie is written only while the flag is on.

## Where a new session goes

1. Google returns to `/auth/callback` (`src/app/auth/callback/route.ts`), which exchanges the code for a session; a failed exchange goes to `/?error=oauth_failed`.
2. `/auth/post-signin` (`src/app/auth/post-signin/page.tsx`) draws nothing: it calls `business-identity-get` and answers with a plain redirect. It has no loading screen on purpose (MESITA-6867): one made Next paint a "Signing you in…" page with the onboarding steps before every hop, on each return visit too.
3. `business-identity-get` creates the `consumers` row on the first call, accepts any open team invite sent to that Google email (the person lands in the invite's role, editor or viewer), and answers the places the person runs or asked to run, each `owner`, `pending`, `expired` or `rejected`, plus every feature flag.
4. Then it routes, first match wins:
   - not a Google account → `/auth/signout?error=google_only`, which ends the session and returns to `/`;
   - their own organization never named → `/welcome` (`src/app/welcome/page.tsx`), with the deep link riding as `next` (MESITA-7552, Pato, 2026-12-20: "when onboarding, user creating account, ask name of org"). On the sign-in page's two panels it asks **Name your organization**, "Your places and your team live in it. Only your team sees this name.", one field holding the name it was made with, and **Continue**, then "You can change it later on your organization's page." Continue saves the name, even unchanged, through `business-organization-set` and comes back here; it is asked once;
   - a parked deep link → there;
   - the identity read failed → `/places`;
   - exactly one place they run (any seat) → that place's first page, Bids while the `bids` flag is on, else Customers (`placeHomeHref`);
   - anything else (none, several, only requests, staff) → `/places`.

## Deep links

A signed-out visit to any console address goes to `/?next=<path>`, and the path is parked in the `mb_next` cookie for 15 minutes, because the Google redirect cannot carry it (`lib/safe-next.ts`). `/auth/callback` hands it to post-signin and clears it; sign-out clears it too; a failed Google sign-in keeps it for the retry. This is how the guest app's link to `/claim/<id>` survives sign-in.

## Sign-out

`/auth/signout` (`src/app/auth/signout/route.ts`) ends the session in this browser only (`scope: "local"`) and clears `mb_next`. It acts only on a request the app itself made (`Sec-Fetch-Site` `same-origin` or `none`, else a same-origin Origin or Referer, `src/lib/same-origin.ts`). Any other request gets a plain page, "Sign out of Mesita Business?", with a Sign out button that posts back and a Stay signed in link, so no other site can sign an owner out.

## Account

`/account` (the row at the menu's foot) shows who is signed in (Google's name and email) with Sign out and, while the `business_language` flag is on, **Settings** with Language: English or Español. A pick switches the console at once and is kept in a cookie on this browser. Then **Open Mesita**, the switch to the guest web, and the organizations this account is in, each with "Yours" or its role. Nothing is billed there. A failed identity read still shows "Signed in" with Sign out.

## Languages

Every sentence comes from the console's catalogs in `src/i18n/locales/<area>/` (`en.json`, `es-MX.json`). Buttons, menu words, box titles and product names stay in English by design. How Mesita's languages work is [Languages](../languages/README.md).
