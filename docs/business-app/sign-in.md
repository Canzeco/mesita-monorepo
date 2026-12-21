# Sign-in

Mesita Business signs in with Google or an emailed code, owners and Mesita staff alike (the code since MESITA-7565, Pato 2026-12-20: "enable email auth in supabase, not only google"). This file covers the sign-in page, the Google round trip, the email code, where a new session is sent, deep links, sign-out and the Account page. Guest sign-in (Apple, Google or a phone code) is a different system: [Sign-in](../sign-in/README.md).

## Google or an email code

Every `business-*` Edge Function takes an account whose email is confirmed and that holds a Google identity or an email identity under that same email (`isBusinessAccount` in `_shared/core/auth-super-admin.ts`, read from the Auth server, never the token). Anything else, a phone-only guest above all, gets 403 `google_only` (the code keeps its old name; the apps read it), and the console signs that session out.

An email identity proves its inbox only because Supabase Auth confirms every email: `mailer_autoconfirm` is off in the cloud (MESITA-7565). While it was on (MESITA-6592), a password sign-up for an owner's address would have passed as the owner, which is why Business refused email identities until then. Business offers no passwords, only the code. The first sign-in creates the person's `consumers` row (an owner is a guest account too), with no phone. On the phone app, a guest signed in with Apple or a phone number links Google to the same account before entering Business ([Mobile app](../mobile-app/README.md)).

## The sign-in page

`/` (`src/app/page.tsx`, drawing `components/auth/SignIn.tsx`) is static and is the sign-in only, no landing (MESITA-6857, Pato 2026-12-13: "business.mesita.ai should not have landing. its a direct sign page"; the landing with its hero, How it works and Getting started is gone). It shows the phone app's bar, then two halves (Pato, 2026-12-18, MESITA-7396). The left is a restaurant owner's photo (`public/signin.webp`, the guest web's For Businesses photo) with "More customers. Prepaid sales." and one line over it. The right is the sign-in: the Mesita mark, "Mesita Business" with the Beta tag, "Sign in to manage your place.", the sign-in error if any, the Google button (`GoogleSignInButton`), an "or" rule, the email-code form (`EmailCodeSignIn`), and Terms and Privacy at the foot. Under 1024px the photo is a band about a third of the screen tall, over the sign-in. Google's account chooser always shows (`prompt=select_account`).

A signed-in visitor on `/` is sent to `/auth/post-signin`. Errors come back as `?error=`: `oauth_failed` ("Google sign-in didn't finish. Try again.") or `google_only` ("Mesita Business signs in with Google or an email code. Sign in one of those ways to continue."). A failure to start sign-in shows "Couldn't start Google sign-in. Try again." under the button.

**Language before sign-in.** A signed-out page has no identity to read the `business_language` flag from. The sign-in page and the sign-in hop paint English, then switch in the browser to the language saved in the `mesita_business_lang` cookie (`PublicI18n` in `i18n/I18nProvider.tsx`). The cookie is written only while the flag is on.

## The email code

`EmailCodeSignIn` asks for an email, then calls Supabase's `signInWithOtp` (a new email makes the account). Auth mails an 8-digit code (`mailer_otp_length`, the template "Your Mesita code", valid one hour); the form swaps to a code field with Sign in, Send a new code and Use another email. `verifyOtp` checks the code in the browser, which writes the session cookie, and the browser loads `/auth/email` (`src/app/auth/email/route.ts`), which routes exactly like the Google callback. Refusals say "That code didn't work. Check it, or send a new one.", "Too many codes for now. Wait a minute, then try again." (a 429) or "Couldn't send the code. Try again."; Supabase's own words go to the console only.

**Sending.** The cloud project has no custom SMTP yet, so Auth uses Supabase's built-in mailer, which reaches only members of the Supabase organization, about 2 emails an hour. Real owners receive codes once a provider is set: Resend's SMTP (`smtp.resend.com`, port 465, user `resend`, the API key as password) in Auth's SMTP settings, the same key as `EMAIL_API_KEY` ([Vendors](../operations/vendors-access-secrets.md)).

## Where a new session goes

1. Google returns to `/auth/callback` (`src/app/auth/callback/route.ts`), which exchanges the code for a session; a failed exchange goes to `/?error=oauth_failed`. An email code lands on `/auth/email` instead. Both hand over through `landSignedIn` (`src/lib/auth-landing.ts`).
2. `/auth/post-signin` (`src/app/auth/post-signin/page.tsx`) draws nothing: it calls `business-identity-get` and answers with a plain redirect. It has no loading screen on purpose (MESITA-6867): one made Next paint a "Signing you in…" page with the onboarding steps before every hop, on each return visit too.
3. `business-identity-get` creates the `consumers` row on the first call, accepts any open team invite sent to that email (the person lands in the invite's role, editor or viewer), and answers the places the person runs or asked to run, each `owner`, `pending`, `expired` or `rejected`, plus every feature flag.
4. Then it routes, first match wins:
   - an account the door refuses (`google_only`) → `/auth/signout?error=google_only`, which ends the session and returns to `/`; nothing is asked of a new account before its first page (the `/welcome` naming step of MESITA-7552 was removed with organizations, MESITA-7554);
   - a parked deep link → there;
   - the identity read failed → `/places`;
   - exactly one place they run (any seat) → that place's first page, Bids while the `bids` flag is on, else Customers (`placeHomeHref`);
   - anything else (none, several, only requests, staff) → `/places`.

## Deep links

A signed-out visit to any console address goes to `/?next=<path>`, and the path is parked in the `mb_next` cookie for 15 minutes, because neither the Google redirect nor the code's hop carries it (`lib/safe-next.ts`). `/auth/callback` and `/auth/email` hand it to post-signin and clear it; sign-out clears it too; a failed Google sign-in keeps it for the retry. This is how the guest app's link to `/claim/<id>` survives sign-in.

## Sign-out

`/auth/signout` (`src/app/auth/signout/route.ts`) ends the session in this browser only (`scope: "local"`) and clears `mb_next`. It acts only on a request the app itself made (`Sec-Fetch-Site` `same-origin` or `none`, else a same-origin Origin or Referer, `src/lib/same-origin.ts`). Any other request gets a plain page, "Sign out of Mesita Business?", with a Sign out button that posts back and a Stay signed in link, so no other site can sign an owner out.

## Account

`/account` (the row at the menu's foot) shows who is signed in (your Business name and photo, Google's until you set them, never the guest app's: MESITA-7576, and the email) with Sign out and, while the `business_language` flag is on, **Settings** with Language: English or Español. A pick switches the console at once and is kept in a cookie on this browser. Then **Open Mesita**, the switch to the guest web, and the places this account runs, each with its role, and Leave for an editor or a viewer. Nothing is billed there. A failed identity read still shows "Signed in" with Sign out.

## Languages

Every sentence comes from the console's catalogs in `src/i18n/locales/<area>/` (`en.json`, `es-MX.json`). Buttons, menu words, box titles and product names stay in English by design. How Mesita's languages work is [Languages](../languages/README.md).
