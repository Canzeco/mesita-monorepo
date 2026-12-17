# Me › Profile

Me › Profile is where a guest edits who they are: photo, first and last name, sex, year of birth, and privacy level. The phone number is not here: it is how a guest signs in ([The phone number](../sign-in/phone-number.md)). Names, sex and year are saved together with one Save button; the photo uploads the moment it is picked, and the privacy level is saved the moment it is chosen. The screen is `apps/mobile/shared/src/features/identity/screens/profile-screen.tsx`; every write goes through `consumer-profile-update`.

## The page

On a white page:

- **The photo:** 96px in a hairline ring, a camera badge, and "Change photo" under it. A tap on either opens the photo picker and uploads at once ([The account](the-account.md#the-photo)).
- **One rounded card of rows**, each 56pt tall, the label in a 112pt grey column and the value on the right, hairlines between:
  - **First name** and **Last name**, typed in the row.
  - **Sex**, a row with a chevron that opens a window of Female · Male · Other, a check on the chosen one; "Choose" while nothing is stored.
  - **Year of birth**, a row that opens a window with a wheel of years (newest first, never under 14), an age note and Done. With nothing stored, Done without turning the wheel picks 2000. A minor's year is locked and shows no chevron.
  - **Privacy**, a row that opens a window of Private (lock) and Public (eye), each with its line; it saves on the pick. For a minor, or a guest with no year, the window shows why it is locked instead. The levels are [Privacy levels](../social/privacy-levels.md).
- **Save**, under the card: full width, 48pt, round. Grey and off until a field differs from what is stored; ink when one does; "Saving…" while it saves, then "Saved" for two seconds.

## The rules

- The form's check (`checkDraft` in `features/identity/model.ts`) needs a first name, a last name, a sex, and a four-digit year from 1900 to this year that makes the guest at least 14. The first thing wrong is said over Save once something changed. A failed save keeps every edit.
- Save sends `first_name`, `last_name`, `sex` and `birth_year` only, never a day or month. The privacy level is sent alone as `social_level`.
- The server checks again. A minor's year cannot change (403 `birth_year_locked`); opening the profile is refused for a minor (403 `minor_private`) or a guest with no year (409 `birth_year_needed`).
