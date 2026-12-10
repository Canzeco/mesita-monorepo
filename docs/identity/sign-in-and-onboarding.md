# A1. Sign-in and onboarding

## The three ways in

**Apple · Google · Phone; no email** (MESITA-5404, MESITA-5405). The phone app's sign-in (`features/auth/screens/phone-screen.tsx`) stacks **Continue with Apple** (iOS only: `expo-apple-authentication`'s system sheet, then `signInWithIdToken` with a SHA-256 nonce), **Continue with Google** (Supabase's Google sign-in in `WebBrowser.openAuthSessionAsync`, PKCE, back to `mesita://auth/callback`, which `links.ts` ignores) and **Continue with phone** (the number field, an SMS code, with Other ways to come back). Under them, **Sign in as Business** signs in with Google and opens the Business side instead of Home.

- Supabase's Apple provider is on with client ids `com.mesita.consumer,com.mesita.consumer.dev` (native Apple needs no secret). The redirect allow-list carries `mesita://**` and `mesita-dev://**`. Auth's site URL is `https://mesita.ai` (MESITA-5339).
- Supabase's Email provider stays on for the Admin console's sign-in; guests have no email door, and the Business door refuses an account with a password identity (below).
- **The Business door takes only a real Google sign-in** (MESITA-6592). `requireBusinessRequest` (`_shared/core/request.ts`) reads the account from the Auth server, not the token, and `isBusinessGoogleAccount` (`_shared/core/auth-super-admin.ts`) refuses with 403 `google_only` an account that holds a password (`email`) identity, or whose every Google identity carries an email other than the account's. A phone identity stays allowed (phone guests link Google, MESITA-6343). Without this, a password sign-up for an owner's address plus a linked Google account passed, and `business-identity-get` accepted that owner's place invites. The admin door is stricter: Google identities only (`isGoogleOnlyAccount`).
- **A provider sign-in that fails says why** (MESITA-6312): Supabase's own refusals keep their lines; Apple's `ERR_REQUEST_UNKNOWN` (iOS with no Apple ID signed in, as in every fresh simulator) reads "This device has no Apple ID signed in. Sign in to iCloud in Settings, or use another way."; any other failure reads "Sign-in didn't finish. Try again, or use another way." Each failure is reported to the error log as `signin_apple` or `signin_google`.

## The second step is part of the sign-in

After Auth takes the code or the provider, `finish` (`features/auth/session.ts`) calls `consumer-phone-signin` (MESITA-6318). It stamps the role (never downgrading staff, business or admin), makes the `consumers` row, logs `user=… providers=…` per sign-in and answers whether the guest is onboarded. If it fails, the sign-in shows the error and reports it (`sign_in_record`), never a signed-in app with no guest behind it. For a phone code, Verify then retries only that step for the same number, since the code is spent. The code screen checks a code once: iOS code autofill can fire its change handler more than once.

**Onboarded** (`isOnboarded` in `consumer-phone-signin/signin.ts`) means a first name, a `birth_year` and a sex (`male`, `female` or `other`). A last name is not needed: the reservation asks for it.

## The phone number

**The phone is optional and is Verified or Not verified** (MESITA-5295).

- A phone sign-in's number is Verified from the start. Sign-in never writes the Auth phone back over the profile: `ensureConsumer` seeds it once.
- An Apple or Google guest adds a number on **Me › Phone**. A saved number is Not verified until its SMS code: `auth.updateUser({ phone })` + `verifyOtp(type "phone_change")`. The SMS hook texts the code to the number Auth puts in `sms.phone` (MESITA-6413: until 2026-12-08 it read `user.phone_change`, a field Auth never sends, so such a guest got no code). The verified number becomes the account's, so it signs in too. A number another account signs in with can't be verified ("This number belongs to another Mesita account.").
- **Verified is read, never stored:** `phone_verified` on `consumer-profile-get` / `consumer-profile-update` is true when `consumers.phone` is the Auth account's number (`phoneVerified`, `_shared/consumers/sign-in-code.ts`).
- `consumer-profile-update` takes `phone` (+ and 8–15 digits, or null to remove).
- **A reservation asks for its callback number**: "Call me back at", filled from the profile and editable, sent as `consumer_phone` and written to `reservations.consumer_phone` before the call starts.
- The phone help line (`agent-caller-identify`, which replaced `eleven-a3-verify-caller` and `eleven-a4-verify-caller`) matches the caller's number, by its last 10 digits, against both places and guests.

## Onboarding

**Four steps, one question each** (MESITA-6256, MESITA-6333; `features/identity/screens/onboarding-screen.tsx`): **first name · sex · year of birth · Instagram**, on Mesita pink (#e10069) with a white button in pink type, a thin progress line, a number badge and ‹ Back beside the button.

- **Sex** is three rows (Female · Male · Other); a tap picks and moves on.
- **Year of birth** is one wheel of years, newest first, never one under 14 (iOS's SwiftUI wheel, Android's picker, `@expo/ui/community/picker`). Only `birth_year` is saved; no day or month is asked. Untouched, nothing is chosen and Next says "Pick the year you were born."
- **Instagram** is optional, with Skip: a username or a profile link. An adult's handle is saved shown (MESITA-6264). The photo permission lives only in Me › Instagram ([Instagram on the account](instagram.md)).
- Nothing is sent until **Create account**: the details first, then the handle. If the handle fails the account already exists: "Try again" or "Skip".
- **The age floor counts years only:** current year − `birth_year` ≥ 14, enforced in `consumer-profile-update` (`parseBirthYear`) and the form. Errors include "Mesita is for 14 and over."
- **Name** is first name only at onboarding; Me › Profile edits first and last name ([Me › Profile](profile.md)).

## Signed out

**Anonymous mode** (MESITA-4246, MESITA-5511). With no account a visitor opens Home (Places and Social), Search, any place and its menu and contact. The bar is Home · Search · Sign. Reserve, Bookings, a person card and the Wallet are a member's: a tap asks first, and a link goes to sign-in and comes back. A visitor who is signed in but not onboarded counts as anonymous.

- **Every Edge Function call goes through one gate**, `anonymousGate` (`packages/place-profile/src/lib/anonymous-gate.ts`, copied to the phone) inside `callEdge`. Public reads go through; a real action (Save, Buy, opening a person) opens the "Sign in to …" card, which carries where the visitor stood and a pending Save back after sign-in.
- **What the server shows them:** `consumer-activity-list` answers a caller with no session, or with only the project key, through `consumerOrAnonymousRequest`: each person is "Guest" with age and sex, no photo, handle or Instagram mark, and every time is rounded to the day. A broken session gets a 401 `session_invalid`, never the anonymous view.

## Sessions and closing

- **Sign out signs out this phone only** (`scope: "local"`, MESITA-3808). The Admin and Business consoles' Sign out do the same (MESITA-6009, MESITA-6035).
- **Closing an account** is `consumer-account-delete` (Me › Settings › Delete account). One Google account can span Consumer, Business and Admin, so it refuses with 409 `runs_a_place` or `is_admin` before Stripe or the tombstone. What it clears is [Data map and privacy](data-map-and-privacy.md).
