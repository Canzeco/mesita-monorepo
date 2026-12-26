# Privacy levels

A member's privacy level decides what other guests see of them in Social, and whether they see Social at all. There are two levels a guest can pick, **Private** and **Public**, and Public is the default. Minors, members with no year of birth and the test guest are always Private. This file is the rule; where another Doc disagrees, this one wins. Browsing, paying, prepaying and the QR never depend on it.

## What each level shows

- **Private:** the member appears nowhere in Social, past events included: not in the feed, not on a place's Social tab, not on a person card, not in the likes preview or any likes total. A Private member also **sees nobody**: the feed and the person card answer with a reason instead of rows (`blocked`: `private`, `minor` or `no_birth_year`), and the app explains it with a button to Me › Profile where a fix exists.
- **Public, no Instagram:** the first name in words ("Sofia") and a face that is a circle in the sex's colour (female pink, male blue, other black) with the age in it. No photo, no handle, no Instagram mark. The one exception is the likes preview on Home cards, which draws any shown liker's photo when they have one, else their initials, and names no one but the lead ([The likes preview on Home](likes-preview-on-home.md)).
- **Public, with a saved Instagram handle:** the first name, the photo and the **@handle**, on likes and views alike. Every member who sees Social gets the full handle and its link to Instagram. Internally this is the `instagram` level; the app shows it as Public.
- **Signed-out visitors** see everyone as "Guest" with the age-and-sex face, never a name, photo or handle, and every time rounded to its day.

## Who is always Private

- **Under 18.** The age is counted by the year alone, so a member counts as an adult only when this year minus the birth year is **19 or more**. A minor cannot leave Private: `consumer-profile-update` answers 403 `minor_private`, and refuses a minor's change of birth year with 403 `birth_year_locked`.
- **No year of birth.** Without one, nothing proves the member is an adult.
- **The test guest.**
- The birth year itself never leaves the server; only the computed age of a surely-adult member does.

## Instagram is shared by default

Saving a handle shares it: `consumer_instagram_set_handle` sets `instagram_handle_shown` to true. There is no separate share switch. The one exception protects someone else: a handle that another guest has **proved** is theirs stays saved but never shows as this member's. Sharing never needs proof; an unproved handle shows with the grey "Not verified ?" mark. Proof (`consumer_instagram.instagram_proved_at`) is stamped only by Mesita's Instagram DM, which is built and switched off behind the `instagram_verification` flag. How the handle is saved and proved is in [Instagram on the account](../consumers/instagram.md).

## Where the guest sets it

Me › Profile has a **Privacy** row that opens a window with two choices, Private (lock) and Public (eye), saved on the pick. For a locked member the window says why instead. The app sends `social_level` `private` or `public` to `consumer-profile-update`, which writes the one column `consumers.social_private` (`levelPatch`). A stored or sent `instagram` level is read as Public and never written by the app. The profile screen is `apps/mobile/shared/src/features/identity/screens/profile-screen.tsx`; the field itself is described in [Profile](../consumers/profile.md).

## The rule, written once

- **SQL:** `consumer_social_level(c)` returns `private`, `public` or `instagram` from `consumers.social_private`, `is_test_guest`, `birth_year`, and the member's `consumer_instagram` row (a handle, `instagram_verified_at`, which is the time it was saved, and `instagram_handle_shown`). Every reader gates on `consumer_social_level(c) <> 'private'`.
- **TypeScript twin:** `_shared/social/social-level.ts` (`socialLevel`, `socialLock`, `socialBlocked`, `shownAge`, `shownSex`) repeats it for the Edge Functions that shape answers and decide what the viewer may see.
- **Handles:** `place_shown_handle(c)` is the only way any reader returns a handle; it returns one only at the `instagram` level. A viewer who is not blocked from Social (`socialBlocked`) sees every returned handle whole; a blocked viewer gets no rows at all. The viewer's own handle plays no part, and no handle is masked.
- **Counts:** `place_like_shown(c)` (not deleted and not Private) decides which likes count in the likes total and the likes preview, so a Public member with no handle still counts.

A place's owner is not a guest: Mesita Business's Views and Likes pages name a place's guests under its own rules ([Business app](../business-app/README.md)). A live bid is the exception that follows this file: it shows the place a bidder's handle only through `place_shown_handle`, and their visits and spend there only when `consumer_social_level` is not `private`, and both only when the guest bid with Show my profile on ([Who is bidding](../bids/business-app.md#who-is-bidding)).
