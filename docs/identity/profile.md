# F. Me › Profile

`profile-screen.tsx` draws Me › Profile on a white page.

- **The photo:** 96px in a hairline ring, with a 32px ink camera badge and "Change photo" under it. A tap on either opens the photo picker and uploads at once.
- **One rounded card of rows**, each 56pt tall, the label in a 112pt grey column on the left and the value in semibold on the right, hairlines between:
  - **First name** and **Last name**, typed in the row itself.
  - **Sex**, a row with a chevron that opens a window of Female · Male · Other with a check on the chosen one (a picker, never pills); "Choose" while nothing is stored.
  - **Year of birth**, a row that opens a window with the wheel of years (newest first, never under 14, `@expo/ui/community/picker`), the age note under it and Done. Opening it with nothing stored and pressing Done picks the wheel's 2000. A minor's year is locked and draws no chevron.
  - **Privacy**, a row that opens a window of Private (lock) and Public (eye) with their lines, saved on the pick, or the locked reason for a minor or a guest with no year ([Privacy levels](../social/privacy-levels.md)).
- **Save**, under the card: full width, 48pt, round; grey and off until a field differs from what is stored, ink when it does, a spinner while saving, then "✓ Saved" for two seconds. The first thing wrong (an empty name, no sex, a bad year) is said over Save once something changed, and a failed save keeps every edit.

**The writes** go through `consumer-profile-update`: Save sends the names, sex and the year of birth only (never a day or month), and the privacy level is sent alone on its pick.
