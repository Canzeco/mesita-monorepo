# A. What the guest has

The account itself, how a guest signs in and onboards, is [Sign-in and onboarding](sign-in-and-onboarding.md); the Instagram handle is [Instagram on the account](instagram.md).

## The member number

`consumers.code`, canonical `0000-0000`, assigned by `consumer_code_generate()` (the sequence `consumer_code_seq`) on the first profile read. A code already stored is skipped: when the sequence has fallen behind the stored codes, it jumps past the highest once (MESITA-6530), never a 500. It is the one key that finds a guest without collisions (a name can match several people). The phone app does not print it: neither Me's ink card nor Me › Profile (MESITA-6342) shows it.

## Plan: Free or Mesita One

`consumers.plan` is `free` or `premium` (a CHECK, default `free`). **Mesita One is a label only:** the stored value stays `premium`; never rename it to match. Plan is what a guest pays for.

- **What it does today:** it sets the monthly reservation cap, **Free 3, Mesita One 10** a calendar month (MESITA-5135; `RESERVATION_CAP_BY_PLAN` in `_shared/reservations/reservation-cap.ts`, read by `monthlyReservationCap()`; 📞 Reservations). Every other Mesita One benefit not built is marked Soon on Me › Plan.
- **The price** is US\$1 a month (`PRO_PRICE_CENTS` in `_shared/consumers/guest-plan.ts`).
- **Buying and ending it:** Me › Plan (`plan-screen.tsx`) reads `consumer-plan-get` (the plan, this month's use against the cap, the price; a stored subscription is read back from Stripe first, because there is no webhook). Upgrade calls `consumer-plan-start`, which opens Stripe Checkout; Cancel calls `consumer-plan-cancel` (no more renewals, the paid month runs out, nothing is refunded), and Keep calls `consumer-plan-start` again to turn the renewal back on. The subscription lives in `plan_stripe_subscription`, `plan_livemode`, `plan_paid_until` and `plan_cancel_at_period_end`. Closing the account ends it at Stripe first ([Data map and privacy](data-map-and-privacy.md)).
- **No client writes Plan.** No client policy updates `consumers`; `consumer-profile-update` returns 400 `field_not_writable` for a Plan or operator key. An operator's grant (Mesita One with no subscription) shows on Me › Plan with no action, but no console screen makes one: the operator writers (`admin_set_guest_standing`, `admin-web-set-guest-standing`) are gone.

## The reservation cap override

`consumers.reservation_cap_override` (integer 0..1000, a CHECK; null = the plan's cap; 0 blocks reservations for that guest) is still read by the cap. Its writer, the RPC `admin_set_guest_reservation_cap`, was dropped on 2026-12-03 (MESITA-5446, PR 5369), so nothing sets it now. `consumer-profile-update` refuses `reservation_cap_override` / `reservationCapOverride` like the other operator keys.

## The photo

`consumers.avatar_url`, in the `consumer-avatars` bucket under the guest's auth user id: `<uid>/<epoch ms>-<uuid>.jpg|png|webp`, the only name the bucket's insert and update policies accept (MESITA-6196) and the one the phone writes (`features/identity/avatar.ts`). The random `consumers.avatar_key` folder (MESITA-6174) is still a column, `consumer-profile-update` still accepts a URL under it, and the Instagram photo copy uploads there (`${avatarKey ?? consumerId}/instagram-photo-<ms>.<ext>`, `_shared/social/instagram-photo-store.ts`; [Instagram](instagram.md)); the phone's own photo upload does not.

- **Me's ink card photo is a door** (MESITA-5382): one tap opens the native picker; the app shrinks the photo to a 512px square JPEG at 0.85 (`features/identity/avatar.ts`), uploads it and patches `avatar_url` through `consumer-profile-update`, which refuses any URL that is not a public object this account just uploaded (`update-profile-fields.ts`). Me › Profile's photo does the same.
- **A replaced or cleared photo is deleted** with its sizes (MESITA-6074; [Data map and privacy](data-map-and-privacy.md)).
- **The Instagram photo** is a permission, off by default ([Instagram on the account](instagram.md)).

## Language

`consumers.locale` is nullable text with a CHECK allowing only `en`, `es-MX` or `pt-BR`, the catalogs' own codes (any `es-*` device maps to `es-MX`) (MESITA-5707). **Null means "follow the device":** the app uses the device's language, and server-written text (a push, a notification row) falls back to the device's language, then English. A value is the guest's own choice and follows them across devices.

- `consumer-profile-get` answers `locale` (null or one of the three). `consumer-profile-update` takes `locale`: one of the three, or null to go back to the device; anything else is a 400 `bad_locale` before the row is read. The list is `GUEST_LOCALES` (`_shared/consumers/consumer-doc.ts`).
- **The phone app follows it behind the feature flag `guest_language`** (MESITA-5827, `features/settings/language.ts`): on, the app reads the saved `locale`, else the phone's first language with a catalog, else English, and Settings' Language row writes it (Device language saves null). Off, signed out, or before the profile is read, the app reads English. The push sender reads the same flag (MESITA-5826).

## Name, sex and year of birth

First and last name, sex (`female`, `male` or `other`) and `birth_year` (smallint, 1900–2100). `birthday` (a full date) is legacy: the app no longer sends it. Onboarding asks the first name, sex and year; Me › Profile edits all four ([Me › Profile](profile.md)). The year decides the age floor (14) and whether Social treats the guest as an adult (Docs › Social › [Privacy levels](../social/privacy-levels.md)).
