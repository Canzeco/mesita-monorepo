# Privacy levels

A member's privacy level decides whether **the people who run a place** see their name on an open or a like. There are two levels a guest can pick, **Private** and **Public**, and Public is the default. Minors, members with no year of birth and the test guest are always Private. This file is the rule; where another Doc disagrees, this one wins. Browsing, paying, prepaying and the QR never depend on it.

**Between guests it decides nothing any more.** Since Social was removed (MESITA-8234) no guest or visitor sees what another person liked or opened, Public or Private. The setting stays because places still read it.

## What each level shows a place's team

- **Private:** "A private user" and the day, from the next UTC day, on opens and likes ([Views](../business-app/views.md#a-private-member)).
- **Public:** the first name and photo, old opens and likes included.
- **Records of money or a table** keep the name the place needs, at any level: what the guest pays, reserves, buys or gifts there.
- **A live bid** shows the place a bidder's visits and spend there only when `consumer_social_level` is not `private`, and only when the guest bid with Show my profile on ([Who is bidding](../bids/business-app.md#who-is-bidding)).

Changing the level covers the past as well: going Public puts the name on old events, going Private takes it off. Nothing about the level is stored on an event.

## Totals

Mesita Likes counts likes of Public members only. A count that moved for a Private member would tell the minute they liked the place (MESITA-8173).

## Who is always Private

- **Under 18.** The age is counted by the year alone, so a member counts as an adult only when this year minus the birth year is **19 or more**. A minor cannot leave Private: `consumer-profile-update` answers 403 `minor_private`, and refuses a minor's change of birth year with 403 `birth_year_locked`.
- **No year of birth.** Without one, nothing proves the member is an adult.
- **The test guest.**
- The birth year itself never leaves the server.

## Where the guest sets it

Me › Profile has a **Privacy** row that opens a window with two choices, Private (lock) and Public (eye), saved on the pick. Each says what a place's team sees, and that no other guest sees what you like or open. For a locked member the window says why instead. The app sends `social_level` `private` or `public` to `consumer-profile-update`, which writes the one column `consumers.social_private` (`levelPatch`). The profile screen is `apps/mobile/shared/src/features/identity/screens/profile-screen.tsx`; the field itself is described in [Profile](../consumers/profile.md).

## The rule, written once

- **SQL:** `consumer_social_level(c)` returns `private` or `public` from `consumers.social_private`, `is_test_guest` and `birth_year`.
- **TypeScript twin:** `_shared/social/social-level.ts` (`socialLevel`, `socialLock`) repeats it for the Edge Functions.
- **No handle leaves the server** (MESITA-8233): `place_shown_handle(c)` answers null for everyone.
- **Counts:** `place_like_shown(c)` (not deleted and not Private) decides which likes count in the total.
