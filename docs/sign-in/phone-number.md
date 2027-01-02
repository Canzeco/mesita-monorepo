# The phone number

A guest's phone number is optional, and it is either Verified or Not verified. A guest who signs in by phone code has a verified number from the start. **A guest signs up with a phone or with Google or Apple, and is never asked to add a number later** (Pato, 2026-12-17, MESITA-7216). The number is never shown to other guests.

## Where it lives

`consumers.phone`, written through `consumer-profile-update`, which takes `+` and 8–15 digits, or null to remove it (anything else is 400 `bad_phone`). A phone sign-in seeds it once when the row is made; signing in again never writes the Auth phone over it.

**Verified is read, never stored.** `consumer-profile-get` and `consumer-profile-update` answer `phone_verified`: true when `consumers.phone` is the Auth account's own number (`phoneVerified` in `_shared/consumers/sign-in-code.ts`).

## No page to change it

No screen adds, changes, verifies or removes the number. The Phone page (`/me/phone`) is gone since 2027-01-02 ([Gone for good](../operations/gone.md)), and its old address opens Settings.

The server still serves that page for phone builds made before then: `consumer-profile-update` takes `phone`, and Auth's phone change texts a code to the new number. That code goes through the same hook and limits as a sign-in code, counted against the new number ([The sign-in text message](text-message.md), [Where a code may go, and how many](code-limits.md)). A number another account already signs in with cannot be verified.

## Where the number is used

- **A reservation never asks for it.** The news comes in the app. Mesita calls this number only in the console's "Guest's phone" test mode, where the guest plays the restaurant ([Reservations](../reservations/guest-side.md#mesita-never-phones-the-guest)).
- Settings' Account row says how the guest signs in and opens nothing: the verified number, else Google or Email with the address.
