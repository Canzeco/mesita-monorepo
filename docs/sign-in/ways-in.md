# The ways in

A guest signs in with Apple, Google or a phone code; there is no email door for guests. Whatever the way, Supabase Auth lands a session, and then the app's second step, `consumer-phone-signin`, makes the guest's row. Only when both succeed is the guest signed in. The screens are `apps/mobile/shared/src/features/auth/screens/phone-screen.tsx` and `code-screen.tsx`; the logic is `apps/mobile/shared/src/features/auth/session.ts`.

## The sign-in page

The first page stacks the ways in, with the way this phone last used marked:

- **Continue with Apple** (iOS only): the system's Apple sheet (`expo-apple-authentication`) with a SHA-256 nonce, then `signInWithIdToken`.
- **Continue with Google**: Supabase's Google sign-in in a browser auth sheet (`WebBrowser.openAuthSessionAsync`, PKCE), returning to `<scheme>://auth/callback` (`mesita://` in the store app, `mesita-dev://` in the dev build).
- **Continue with phone**: swaps the buttons for a country chip and number field, with "Other ways" to go back. The app checks the number's shape first (`phoneOf` in `features/auth/model.ts`), then `signInWithOtp` asks Auth to text a 6-digit code ([The sign-in text message](text-message.md)). The code page allows a resend after 60 seconds and checks each code once, because iOS code autofill can fire more than once.
- **Mesita Business** is its own app; on the phone it signs in with Google only (the web also takes an email code) ([Two apps](../mobile-app/two-apps.md)); Mesita's sign-in has no Business line.

**How it looks** (the design system, MESITA-7616): the photo, the wordmark and a 34pt headline, 20pt side margins. Every control is a 50pt capsule, as the system's Button: Apple and Google outlined in white with their 18pt mark, the phone way the `primary` pink with dark words, 17pt semibold; "Last used" is a 20pt white capsule on the button's top edge. The number field is a white capsule of the same height, the country chip (the system's 36pt Chip) 8pt inside its left end, the label 8pt above it and the placeholder `faint`. The code page's field is the same white capsule; notes sit on the photo's `scrim`, errors on white. The country list's rows are 44pt. Onboarding's pink pages turn the button over: white with `tint-text` words.

**A provider sign-in that fails says why.** Supabase's own refusals keep their words. Apple's `ERR_REQUEST_UNKNOWN` (no Apple ID on the device, as in every fresh simulator) reads "This device has no Apple ID signed in. Sign in to iCloud in Settings, or use another way." Anything else reads "Sign-in didn't finish. Try again, or use another way." Each failure is reported as `signin_apple`, `signin_google` or `signin_business`. Closing the sheet is not an error.

**Auth settings.** In the cloud project, Supabase's Google and Apple providers are on (Apple's client ids are the app's bundle ids, `com.mesita.consumer` and `com.mesita.consumer.dev`) and the redirect allow-list carries both app schemes. Which methods are on and the allow-list are in `supabase/supabase/auth-settings.json`, written to production by a merge ([Auth settings](../operations/auth-settings.md)); the providers' keys are in the Supabase dashboard. `supabase/supabase/config.toml` configures only the local stack; never `supabase config push`. Supabase's Email provider is on since 2026-12-20 for Mesita Business's email code, with `mailer_autoconfirm` off so every email is confirmed (MESITA-7565); it was off before then, whatever this page said. The guest app has no email door. Nothing needs `https://rewards.mesita.ai/auth/callback` on the same list any more (MESITA-8195). Manual linking, which the phone's Business side needs to add Google to an account, was off in production when read on 2026-12-30; that app is paused.

## The second step

After Auth takes the code or the provider, `finish` in `session.ts` calls `consumer-phone-signin` (the name is older than its job; it serves every way in). The function:

1. Refuses 400 `no_identity` an account with neither phone nor email.
2. Logs one line, `user=<id> providers=<list>`, never the phone or email.
3. Stamps `app_metadata.role` as `consumer`, never downgrading `staff`, `business` or `admin`.
4. Makes the `consumers` row on first sign-in (`ensureConsumer`): a member number from `consumer_code_generate()` and, for a phone sign-in, the phone. Sign-in never writes the Auth phone over an existing row.
5. Answers 410 `account_deleted` ("This account is closed.") for a closed account; otherwise the row and `onboarded`.
6. Credits a share link: if the app opened a shared link (`?s=<code>`) before this first sign-in, a new account made within 60 minutes is credited to that code once, within 30 days of opening it (`_shared/social/share-codes.ts`). This never fails the sign-in.

**If the second step fails** the app shows the error and reports it (`sign_in_record`); it never opens a signed-in app with no guest row behind it. Because a phone code is spent once it is right, tapping Verify again re-runs only the second step for the same number.

**Onboarded** (`isOnboarded` in `_shared/consumers/phone-signin.ts`, mirrored by `isComplete` in the app) means a first name, a `birth_year` and a sex of `male`, `female` or `other`. A last name is not needed; the reservation asks for it. Not onboarded, the app opens [Onboarding](onboarding.md).

## The Business and Admin doors

One account can be a guest, a place's manager and an admin. The Business door takes Google or an email code: `requireBusinessRequest` (`_shared/core/request.ts`) reads the account from the Auth server, not the token, and `isBusinessAccount` (`_shared/core/auth-super-admin.ts`) refuses with 403 `google_only` an account whose email is unconfirmed, or that holds no Google or email identity under its own email (a phone-only guest). A phone identity beside one of those is allowed, since phone guests link Google. The Admin door is stricter: Google identities only (`isGoogleOnlyAccount`). In the guest app a `google_only` refusal leaves the session alive.
