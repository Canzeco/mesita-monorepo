# The account

A guest's account is one `consumers` row, plus an optional `consumer_instagram` row. This page lists what is on them, how each fact is written, and the few other tables that belong to a guest. How the row is first made is [Sign-in](../sign-in/README.md); the Instagram half is [Instagram on the account](instagram.md); the Plan is [Plan](plan.md).

## The two tables

**`consumers`**, one row per guest, `id` = the Auth user id: `id, created_at, deleted_at, first_name, last_name, full_name, phone, sex, birthday, birth_year, avatar_url, avatar_key, code, locale, pay_method, social_private, reservation_cap_override, is_test_guest, plan, plan_stripe_subscription, plan_livemode, plan_paid_until, plan_cancel_at_period_end`.

**`consumer_instagram`**, one row per guest who saved a handle (no row = no Instagram): `consumer_id, instagram_handle, instagram_handle_shown, instagram_followers_count, instagram_followers_emulated, instagram_verified_at, instagram_proved_at, instagram_synced_at, use_instagram_photo, instagram_photo_asked_at`.

Both have RLS on and no client policy. `_shared/consumers/consumer-doc.ts` is the one writer: `writeConsumer` takes one flat patch, checks it with `validateConsumerPatch` (`_shared/consumers/consumer-doc-patch.ts`: the closed key set and the stored shape), splits it into its two halves and writes them through the database function `consumer_write()` in one transaction, the Instagram half first, so a refused handle writes nothing. `consumerSelect` and `foldInstagram` (`_shared/consumers/consumer-instagram.ts`) read the pair back as one flat row.

## The doors

- **`consumer-profile-get`** reads the guest's own account, with the `guest_language` and `realtime` feature flags beside it.
- **`consumer-profile-update`** writes it (`_shared/consumers/profile-update.ts`, `update-profile-fields.ts`). It takes names, sex, `birth_year`, `avatar_url`, `locale`, `phone`, `social_level`, `use_instagram_photo` and `instagram_handle_shown`. It refuses loudly rather than ignoring:
  - 400 `field_not_writable` for `plan`, `reservation_cap_override` / `reservationCapOverride` or `diamond`: no client sets them.
  - 400 `field_removed` for `appear_anonymous`, a retired field.
  - 400 `bad_locale`, `bad_phone`, `avatar_name_reserved`; 403 `birth_year_locked`, `minor_private`; 409 `birth_year_needed`, `instagram_needed`; 429 `photo_too_soon`.

## The member number

`consumers.code`, written `0000-0000`, is given when the row is made, by `consumer_code_generate()` from the sequence `consumer_code_seq`. If the sequence has fallen behind the codes already stored, it jumps past the highest one once and steps over any still taken, so it never fails. It is the one key that finds a guest without ambiguity (names collide). The phone app does not print it. An admin database reset restarts the sequence at 0000-0000.

## Name, sex and year of birth

- `first_name` and `last_name`; `full_name` is derived from them by a trigger, so writers set only the two.
- `sex`: `female`, `male` or `other`.
- `birth_year`: a smallint, 1900–2100. Only the year is ever asked. `birthday` (a full date) is a legacy column no app sends; an old client that sends it gets its year written too.
- The year sets the **age floor of 14** (current year − `birth_year` ≥ 14, checked by the form and by `consumer-profile-update`) and whether Social treats the guest as an adult ([Privacy levels](../social/privacy-levels.md)). A minor's year cannot be changed by the guest (403 `birth_year_locked`).

Onboarding asks first name, sex and year ([Onboarding](../sign-in/onboarding.md)); Me › Profile edits all four ([Me › Profile](profile.md)).

## The photo

`consumers.avatar_url` is a public URL in the `consumer-avatars` storage bucket. Mesita Business never reads or writes it: Business keeps its own name and photo in `business_profiles` and `business-avatars`, and shares only the sign-in with the guest app (MESITA-7576, which undid MESITA-7562's one face). A new photo, and a typed name, pass [Edition's safety check](../edition/safety-checks.md) before the save writes them.

- **The phone's upload** (`apps/mobile/shared/src/features/identity/avatar.ts`) shrinks the picked image to a 512px square JPEG at quality 0.85 and stores it at `<auth uid>/<epoch ms>-<uuid>.jpg`. The bucket's insert policy accepts only that shape of name, ending in `.jpg`, `.png` or `.webp`. That insert is the one thing a signed-in guest may do in the bucket: no policy lets a guest read, overwrite or delete an object there (MESITA-7899), so every delete is the service role's. It then sends the URL to `consumer-profile-update`, which accepts only a public object in this account's own folder, named by one plain file name (letters, digits, `.`, `_`, `-`; at most 128 characters, no subfolder, `..` or encoded character, MESITA-8017).
- **The saved photo is a copy** (MESITA-8024): `consumer-profile-update` stores the bytes it read and checked as `saved-<epoch ms>-<uuid>.<ext>` in the same folder, points `avatar_url` at that, builds the three sizes screens load and deletes the upload. No guest can write a `saved-` name, so a saved address can never show a picture that was not checked, even after the photo is deleted. Sending the address the row already holds changes nothing.
- **A second folder**, the guest's random `consumers.avatar_key`, holds the copied Instagram photo (`<avatar_key>/instagram-photo-<ms>.<ext>`, [Instagram on the account](instagram.md)); `consumer-profile-update` accepts a URL under it too.
- **A replaced or cleared photo is deleted:** after a changed or cleared `avatar_url` is saved, the previous object and its three sizes are removed, but only when they sit directly in the guest's own folder. Another folder, bucket or foreign URL is never touched.
- With no photo, screens show the name's initial.

## Language

`consumers.locale` is null, `en` or `es-MX` (the list is `GUEST_LOCALES` in `consumer-doc-patch.ts`; any `es-*` device maps to `es-MX`; the column's CHECK still allows `pt-BR`, which nothing writes). **Null means follow the device.** A value is the guest's own choice and follows them to any phone.

- `consumer-profile-update` takes one of the two, or null to go back to the device; `pt-BR`, which older phone builds send, is stored as `en`; anything else is 400 `bad_locale` before the row is read.
- The phone app follows the saved language while the feature flag `guest_language` is on (it is): the saved `locale`, else the phone's first language with a catalog, else English (`apps/mobile/shared/src/features/settings/language.ts`). Settings' Language row writes it; Device language saves null. Signed out, or before the profile is read, the app reads English. Server-written text (a push, a notification) uses the same choice. See [Languages](../languages/README.md).

## Other guest columns

- `phone`: optional, Verified or Not verified ([The phone number](../sign-in/phone-number.md)). It is not unique: two accounts may hold the same typed number, so a number nobody proved never blocks its owner from signing up; only Auth's verified phone is unique (MESITA-7211).
- `social_private`: the privacy level, Private or Public ([Privacy levels](../social/privacy-levels.md)).
- `pay_method`: the guest's chosen way to pay ([Pay bill](../pay-bill/README.md)).
- `reservation_cap_override`: integer 0–1000, null = the number on Admin › Settings › Reservations, 0 blocks reserving. Read by the cap; nothing in any app or console writes it ([Plan](plan.md)).
- `is_test_guest`: the app's test account, flagged by hand. It moves no money, reserves only at a test place, is Private to everyone and counts in no view count; some doors answer it 403 `test_guest` (`_shared/core/test-guest.ts`).
- `deleted_at`: set when the account is closed ([Closing an account](closing-an-account.md)).

## Other guest tables

- `consumer_stripe_customers`: one Stripe customer per guest and Stripe mode, shared by saved cards, the Plan and Premier payments.
- **No guest is ever suspended.** The dormant auto-suspension (five closed bills at one place in 30 days) is gone (MESITA-7275): `consumer_bill_closed()`, the doors' `refuseSuspended`, the phone's Suspended page and the functions `admin-security-list` and `admin-consumer-reinstate`. Its tables are gone, each empty when dropped: `consumer_suspensions` (MESITA-7614) and `consumer_bill_closures` (MESITA-7633). Nothing had ever called it, and Pay has no waiter closing a bill to wire it to. To stop an abusive guest, an operator soft-deletes the account ([Closing an account](closing-an-account.md)).
- `guest_suspensions` is a read-only view that is always empty, readable by `service_role` only, kept so the old `consumer-web-*` functions that old phone builds still call read no error and refuse nobody; it goes when they are retired.

## Operators

Admin › Consumers only lists guests (`admin-consumers-list`). No console screen sets a guest's Plan, cap, name or photo. To hide a guest's photo (abuse, a legal request) an operator clears `avatar_url` or soft-deletes the guest.

**Do not build.** There is no guest Class (Regular or VIP), no invitation code and no guest tier. There is no web guest app: the phone app is where a guest keeps their account, and mesita.ai is the browse-first [Guest web](../guest-web/README.md). The one exception is a place's visits card at rewards.mesita.ai, which signs in to this same account and shows that card alone ([The guest's page](../rewards/guest-page.md)). The phone app shows that card's stamps, and never its QR, on the place's loyalty card under the guest's credits ([on the phone](../rewards/guest-page.md#on-the-phones-loyalty-card)).
