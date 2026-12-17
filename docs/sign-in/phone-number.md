# The phone number

A guest's phone number is optional, and it is either Verified or Not verified. A guest who signs in by phone code has a verified number from the start. **A guest signs up with a phone or with Google or Apple, and is never asked to add a number later** (Pato, 2026-12-17, MESITA-7216). The number is never shown to other guests.

## Where it lives

`consumers.phone`, written through `consumer-profile-update`, which takes `+` and 8–15 digits, or null to remove it (anything else is 400 `bad_phone`). A phone sign-in seeds it once when the row is made; signing in again never writes the Auth phone over it.

**Verified is read, never stored.** `consumer-profile-get` and `consumer-profile-update` answer `phone_verified`: true when `consumers.phone` is the Auth account's own number (`phoneVerified` in `_shared/consumers/sign-in-code.ts`).

## The Phone page

Only one thing opens `/me/phone`: a place's guarantor who signs the contract and has no verified number, because the server refuses that signature without one (`needs_phone`, [The guarantor](../credit-lines/the-guarantor.md)). No row of Me, Profile or Settings leads to it.

`apps/mobile/shared/src/features/settings/screens/phone-screen.tsx`: a centred hero, the phone in a grey circle, the number or "No phone yet", a pill (green Verified, amber Not verified) and "Optional. Only you and Mesita see it." No number: Add phone. A number: one card of rows, Verify (while Not verified), Change and Remove. Change starts at the saved number's country.

**Verifying** is Auth's phone change: `auth.updateUser({ phone })` asks Auth to text a code, and `verifyOtp` with type `phone_change` checks it (`sendPhoneChange` and `verifyPhoneChange` in `features/auth/session.ts`). The code goes through the same hook and limits as a sign-in code, counted against the new number ([The sign-in text message](text-message.md), [Where a code may go, and how many](code-limits.md)). Once typed, the number is the account's own, so it signs in too. A number another account already signs in with cannot be verified: "This number belongs to another Mesita account."

## Where the number is used

- **A reservation never asks for it.** The news comes in the app. The voice agent calls this number only when the place cancels a confirmed table, and in the console's "Guest's phone" test mode ([Reservations](../reservations/guest-side.md#when-mesita-phones-the-guest)).
- **Tables booked by phone.** Once the number is Verified, the tables booked by calling Mesita Line from it before become this account's ([Anyone can book](../voice-agent/guest-calls-in.md#anyone-can-book)).
- Settings' Account row says how the guest signs in and opens nothing: the verified number, else Google or Email with the address.
