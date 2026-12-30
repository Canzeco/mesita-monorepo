# Privacy levels

A member's privacy level decides what other guests see of them in Social, and whether they see Social at all. There are two levels a guest can pick, **Private** and **Public**, and Public is the default. Minors, members with no year of birth and the test guest are always Private, and in Social in no way at all. This file is the rule; where another Doc disagrees, this one wins. Browsing, paying, prepaying and the QR never depend on it.

## What each level shows

- **Private:** the member's **likes** show in the feed and on a place's Social tab as **"A private user"** ([below](#a-private-like)). Nothing else of them does: no view, no person card, no face in the likes preview, no count in a likes total. A Private member also **sees nobody**: the feed and the person card answer with a reason instead of rows (`blocked`: `private`, `minor` or `no_birth_year`), and the app explains it with a button to Me › Profile where a fix exists.
- **Public, no Instagram:** the first name in words ("Sofia") and a face that is a circle in the sex's colour (female pink, male blue, other black) with the age in it. No photo, no handle, no Instagram mark. The one exception is the likes preview on Home cards, which draws any shown liker's photo when they have one, else their initials, and names no one but the lead ([The likes preview on Home](likes-preview-on-home.md)).
- **Public, with a saved Instagram handle:** the first name, the photo and the **@handle**, on likes and views alike. Every member who sees Social gets the full handle and its link to Instagram. Internally this is the `instagram` level; the app shows it as Public.
- **Signed-out visitors** see everyone as "Guest" with the age-and-sex face, never a name, photo or handle, and every time rounded to its day. A private like reads "A private user" to them too.

## A private like

Pato, 2026-12-30 (MESITA-8173): a Private member's like still says that somebody liked the place.

- **What it carries:** the place, and the day (UTC), for everyone, signed in or not. No name, photo, handle, age, sex, id or person card, and nothing that ties two likes of one member together. The liker is not told which one is theirs.
- **It follows the profile as it is now.** Nothing about it is stored on the like. Back to Public, every like shows its member again; turned Private, the name leaves every past like at once.
- **Since when:** only a like made after this shipped shows. `app_config.social_private_likes_since` holds the moment, written once by the migration and never moved; an older like stays out while its member is Private.
- **Not before its day is over.** It shows from the next UTC midnight (18:00 in Mexico City), together with the day's others. Shown at once, it would tell its minute to anyone reading the list again and again, and several appearing together would be one person's.
- **Its place in a list tells no hour.** Both reads put it after the public events of its day. The feed ranks it by its day, orders private likes that score the same by the place's id, and when its pool of 500 ends inside a day's private likes, leaves out all of that day's.
- **No total counts it.** Mesita Likes and Home's total are Public members only, so neither moves when it is made.
- **A block does not hide it.** Missing for the one guest who blocked its member, it would say whose it is.
- **`feed:all` does not announce it:** an event at that instant would tell its time.

## Who is always Private

A guest who is always Private never shows as "A private user" either.

- **Under 18.** The age is counted by the year alone, so a member counts as an adult only when this year minus the birth year is **19 or more**. A minor cannot leave Private: `consumer-profile-update` answers 403 `minor_private`, and refuses a minor's change of birth year with 403 `birth_year_locked`.
- **No year of birth.** Without one, nothing proves the member is an adult.
- **The test guest.**
- The birth year itself never leaves the server; only the computed age of a surely-adult member does.

## Instagram is shared by default

Saving a handle shares it: `consumer_instagram_set_handle` sets `instagram_handle_shown` to true. There is no separate share switch. The one exception protects someone else: a handle that another guest has **proved** is theirs stays saved but never shows as this member's. Sharing never needs proof; an unproved handle shows with the grey "Not verified ?" mark. Proof (`consumer_instagram.instagram_proved_at`) is stamped only by Mesita's Instagram DM, which is built and switched off behind the `instagram_verification` flag. How the handle is saved and proved is in [Instagram on the account](../consumers/instagram.md).

## Where the guest sets it

Me › Profile has a **Privacy** row that opens a window with two choices, Private (lock) and Public (eye), saved on the pick. Each says what it does to likes: Private shows them without the name, and going Public puts the name on them, old ones included. Private also says that a place's team sees likes and opens without the name, and the name on what the guest pays, reserves, buys or gifts there. It leaves out the visits card, which is off for good ([Rewards](../rewards/README.md)): only the staff's scan of a card already full still shows its holder's first name. For a locked member the window says why instead. The app sends `social_level` `private` or `public` to `consumer-profile-update`, which writes the one column `consumers.social_private` (`levelPatch`). A stored or sent `instagram` level is read as Public and never written by the app. The profile screen is `apps/mobile/shared/src/features/identity/screens/profile-screen.tsx`; the field itself is described in [Profile](../consumers/profile.md).

## The rule, written once

- **SQL:** `consumer_social_level(c)` returns `private`, `public` or `instagram` from `consumers.social_private`, `is_test_guest`, `birth_year`, and the member's `consumer_instagram` row (a handle, `instagram_verified_at`, which is the time it was saved, and `instagram_handle_shown`). Every reader gates on `consumer_social_level(c) <> 'private'`, but the two reads of the feed: `social_feed_page` and `social_place_page` write the same rule as a join on `consumers`, because the function would run once a row. `social_private_likes.test.sql` keeps the two one rule.
- **TypeScript twin:** `_shared/social/social-level.ts` (`socialLevel`, `socialLock`, `socialBlocked`, `shownAge`, `shownSex`) repeats it for the Edge Functions that shape answers and decide what the viewer may see.
- **Handles:** `place_shown_handle(c)` is the only way any reader returns a handle; it returns one only at the `instagram` level. A viewer who is not blocked from Social (`socialBlocked`) sees every returned handle whole; a blocked viewer gets no rows at all. The viewer's own handle plays no part, and no handle is masked.
- **Counts:** `place_like_shown(c)` (not deleted and not Private) decides which likes count in the likes total and the likes preview, so a Public member with no handle still counts.

**A place's team follows it too** (MESITA-8185): Mesita Business shows an open or a like of a member who is not Public as "A private user" and its day ([Views](../business-app/views.md#a-private-member)). Records of money or a table keep the name the place needs. A live bid shows the place a bidder's handle only through `place_shown_handle`, and their visits and spend there only when `consumer_social_level` is not `private`, and both only when the guest bid with Show my profile on ([Who is bidding](../bids/business-app.md#who-is-bidding)).
