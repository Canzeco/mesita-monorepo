# Identity

**Who the guest is.** A guest is an **account** with a **member number**, plus **two guest-facing facts: Instagram and Plan**. Instagram is a handle the guest typed, Verified or Not verified. Plan is the subscription, Free or Mesita One. The guest app is the phone app (`apps/mobile`, Expo); its identity model is `features/identity/model.ts`.

**Where the account lives.** A guest is one `consumers` row: `id, created_at, deleted_at, first_name, last_name, full_name, phone, sex, birthday, birth_year, avatar_url, avatar_key, code, locale, pay_method, social_private, reservation_cap_override, is_test_guest, plan, plan_stripe_subscription, plan_livemode, plan_paid_until, plan_cancel_at_period_end`. A guest who saved an Instagram also has one `consumer_instagram` row (no row = no Instagram): `consumer_id, instagram_handle, instagram_handle_shown, instagram_followers_count, instagram_followers_emulated, instagram_verified_at, instagram_proved_at, instagram_synced_at, use_instagram_photo, instagram_photo_asked_at`. Both are Edge-Function only (RLS on, no policy). `_shared/consumers/consumer-doc.ts` is the one writer of both: `writeConsumer` takes one flat patch and splits it, through `consumer_write()`, in one transaction (the Instagram half first, so a refused handle writes nothing); `consumerSelect` and `foldInstagram` (`_shared/consumers/consumer-instagram.ts`, imported by consumer-doc.ts) read the pair as one flat row. `full_name` is derived from `first_name` and `last_name` by a trigger.

**The other guest tables.** `consumer_stripe_customers` (one Stripe customer per guest and mode, used by cards and the plan), `consumer_suspensions`, and `consumer_bill_closures` (recorded by `consumer_bill_closed()`; five closed bills at one place in 30 days suspend the guest). `guest_suspensions` is a read-only view over `consumer_suspensions`, readable by `service_role` only: the frozen `consumer-web-*` functions that old phone builds still call read it to refuse a suspended guest, and it is dropped when those functions are retired. The member number comes from the sequence `consumer_code_seq` through `consumer_code_generate()`; admin Reset restarts it at 0000-0000.

**No operator screen edits a guest.** Admin › People › Consumers only lists guests (`admin-consumers-list`). Nothing in any console sets a guest's Plan or reservation cap.

**Gone, do not rebuild.** Class (Regular or VIP), invitation codes and every guest tier were deleted on 2026-12-03: every guest is the same. The web guest app (`apps/web-consumer`) was deleted on 2026-12-07: the phone app is the only guest app.

## Topics

- [A. What the guest has](what-the-guest-has.md) — the member number, Plan, the reservation cap, the photo, the language
- [A1. Sign-in and onboarding](sign-in-and-onboarding.md) — Apple · Google · Phone, the second step, the phone number, onboarding, signed-out browsing, sign out
- [A2. The sign-in text message](sign-in-sms.md) — who sends the code, its delivery record, the per-number limit, error codes
- [A3. Instagram on the account](instagram.md) — the handle, Verified or Not verified, the switched-off DM proof, the photo permission
- [B. Me](me.md) — the ink card, the eight cells and the pages they open
- [D. Data map and privacy](data-map-and-privacy.md)
- [E. An owner's claim on a place](owner-claim.md)
- [F. Me › Profile](profile.md)
