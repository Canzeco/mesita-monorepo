# Onboarding

Onboarding is the four questions a new guest answers before the app opens: first and last name, sex, year of birth, and an optional Instagram handle. One question per page, nothing saved until the last tap, and only the year of birth is asked, never a day or month. The screen is `apps/mobile/shared/src/features/identity/screens/onboarding-screen.tsx`; its rules are `checkSignUp` and `birthYears` in `apps/mobile/shared/src/features/identity/model.ts`.

## When it shows

The app's gate (`gateOf` in `apps/mobile/shared/src/features/auth/model.ts`) opens onboarding for a signed-in guest whose profile is not complete: no first name, no last name, no year of birth, or no sex. A failed profile read is never a reason to ask. Mesita Business never asks it; that account is asked the first time it signs in to Mesita.

## The four pages

Each page is on Mesita pink with a white button in pink type, a thin progress line, a number badge, a title with no line under it (Pato, 2026-12-17), and ‹ Back beside the button (Android's back button also steps back).

1. **Name**, first and last, so a reservation never asks (Pato, 2026-12-17, MESITA-7256). Prefilled from a Google account's given and family names (else its full name split before the last word); Apple and the phone send none. A guest from before who lacks only a last name sees this page alone, with **Save**. This page also offers "Not you? Sign out".
2. **Sex.** Three rows, Female · Male · Other; a tap picks and moves on, so this page has no button.
3. **Year of birth.** One wheel of years, newest first, never a year under 14 (iOS's SwiftUI wheel, Android's picker, from `@expo/ui`). Untouched, nothing is chosen and Next stays off.
4. **Instagram**, optional, with Skip: a username or a profile link. A typed value that is not a handle is refused on the page. An adult's handle is saved shown. The photo yes is not asked here; it lives on Me › Instagram ([Instagram on the account](../consumers/instagram.md)).

Next stays off until the page is answered.

## Create account

Nothing is sent until **Create account** on the last page. Then the details go first (`consumer-profile-update`: first and last name, sex, `birth_year`), then the handle (`consumer-instagram-claim`). If a field was emptied after its page, the flow goes back to it. If the handle fails, the account already exists: the page offers "Try again" or "Skip".

## The age floor

Current year − `birth_year` ≥ 14, counted by year only, checked by the form and again by `consumer-profile-update`. The wheel offers no younger year. Errors include "Mesita is for 14 and over." Whether a guest counts as an adult, and so may be Public, is a separate, stricter line ([Privacy levels](../social/privacy-levels.md)).

After onboarding, Me › Profile edits first and last name, sex and year ([Me › Profile](../consumers/profile.md)).
