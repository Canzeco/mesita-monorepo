# Privacy levels

A member's privacy level decides whether **the people who run a place** see their name on an open or a like. There are two levels a guest can pick, **Private** and **Public**, and Public is the default. Minors, members with no year of birth and the test guest are always Private. This file is the rule; where another Doc disagrees, this one wins. Browsing, paying, prepaying and the QR never depend on it.

**Between guests it decides nothing any more.** Since Social was removed (MESITA-8234) no guest or visitor sees what another person liked or opened, Public or Private. The setting stays because places still read it.

## What each level shows a place's team

- **Private:** "A private user" and the day, from the next UTC day, on opens and likes ([Views](../business-app/views.md#a-private-member)).
- **Public:** the first name and photo, old opens and likes included.
- **Public, with a saved Instagram handle:** the @handle too. Internally this is the `instagram` level; the app shows it as Public.
- **Records of money or a table** keep the name the place needs, at any level: what the guest pays, reserves, buys or gifts there.
- **A live bid** shows the place a bidder's handle only through `place_shown_handle`, and their visits and spend there only when `consumer_social_level` is not `private`, and both only when the guest bid with Show my profile on ([Who is bidding](../bids/business-app.md#who-is-bidding)).

Changing the level covers the past as well: going Public puts the name on old events, going Private takes it off. Nothing about the level is stored on an event.

## Totals

Mesita Likes counts likes of Public members only. A count that moved for a Private member would tell the minute they liked the place (MESITA-8173).

## Who is always Private

- **Under 18.** The age is counted by the year alone, so a member counts as an adult only when this year minus the birth year is **19 or more**. A minor cannot leave Private: `consumer-profile-update` answers 403 `minor_private`, and refuses a minor's change of birth year with 403 `birth_year_locked`.
- **No year of birth.** Without one, nothing proves the member is an adult.
- **The test guest.**
- The birth year itself never leaves the server.

## Instagram is shared by default

Saving a handle shares it: `consumer_instagram_set_handle` sets `instagram_handle_shown` to true. There is no separate share switch. The one exception protects someone else: a handle that another guest has **proved** is theirs stays saved but never shows as this member's. Sharing never needs proof. Proof (`consumer_instagram.instagram_proved_at`) is stamped only by Mesita's Instagram DM, which is built and switched off behind the `instagram_verification` flag. How the handle is saved and proved is in [Instagram on the account](../consumers/instagram.md).

## Where the guest sets it

Me › Profile has a **Privacy** row that opens a window with two choices, Private (lock) and Public (eye), saved on the pick. Each says what a place's team sees, and that no other guest sees what you like or open. For a locked member the window says why instead. The app sends `social_level` `private` or `public` to `consumer-profile-update`, which writes the one column `consumers.social_private` (`levelPatch`). A stored or sent `instagram` level is read as Public and never written by the app. The profile screen is `apps/mobile/shared/src/features/identity/screens/profile-screen.tsx`; the field itself is described in [Profile](../consumers/profile.md).

## The rule, written once

- **SQL:** `consumer_social_level(c)` returns `private`, `public` or `instagram` from `consumers.social_private`, `is_test_guest`, `birth_year`, and the member's `consumer_instagram` row (a handle, `instagram_verified_at`, which is the time it was saved, and `instagram_handle_shown`).
- **TypeScript twin:** `_shared/social/social-level.ts` (`socialLevel`, `socialLock`, `shownAge`, `shownSex`) repeats it for the Edge Functions.
- **Handles:** `place_shown_handle(c)` is the only way any reader returns a handle; it returns one only at the `instagram` level.
- **Counts:** `place_like_shown(c)` (not deleted and not Private) decides which likes count in the total.
