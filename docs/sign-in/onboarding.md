# Onboarding

Onboarding is the four questions a new guest answers before the app opens: first name, sex, year of birth, and an optional Instagram handle. One question per page, nothing saved until the last tap, and only the year of birth is asked, never a day or month. The screen is `apps/mobile/src/features/identity/screens/onboarding-screen.tsx`; its rules are `checkSignUp` and `birthYears` in `apps/mobile/src/features/identity/model.ts`.

## When it shows

The app's gate (`gateOf` in `apps/mobile/src/features/auth/model.ts`) opens onboarding for a signed-in guest whose profile is not complete: no first name, no year of birth, or no sex. A failed profile read is never a reason to ask. A guest who came in through Sign in as Business goes to the Business side and is asked only when they open the guest side.

## The four pages

Each page is on Mesita pink with a white button in pink type, a thin progress line, a number badge, and ‹ Back beside the button (Android's back button also steps back).

1. **First name.** Prefilled from a Google account's given name (else its full name less the last word); Apple and the phone send none. The last name is not asked; the reservation asks it. This page also offers "Not you? Sign out".
2. **Sex.** Three rows, Female · Male · Other; a tap picks and moves on, so this page has no button.
3. **Year of birth.** One wheel of years, newest first, never a year under 14 (iOS's SwiftUI wheel, Android's picker, from `@expo/ui`). Untouched, nothing is chosen and Next says "Pick the year you were born."
4. **Instagram**, optional, with Skip: a username or a profile link. A typed value that is not a handle is refused on the page. An adult's handle is saved shown. The photo yes is not asked here; it lives on Me › Instagram ([Instagram on the account](../consumers/instagram.md)).

## Create account

Nothing is sent until **Create account** on the last page. Then the details go first (`consumer-profile-update`: first name, sex, `birth_year`), then the handle (`consumer-instagram-claim`). If a field was emptied after its page, the flow goes back to it. If the handle fails, the account already exists: the page offers "Try again" or "Skip".

## The age floor

Current year − `birth_year` ≥ 14, counted by year only, checked by the form and again by `consumer-profile-update`. The wheel offers no younger year. Errors include "Mesita is for 14 and over." Whether a guest counts as an adult for Social is a separate, stricter line ([Privacy levels](../social/privacy-levels.md)).

After onboarding, Me › Profile edits first and last name, sex and year ([Me › Profile](../consumers/profile.md)).
