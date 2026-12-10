# Identity

**Who the guest is.** A guest is an **account** with a **member number**, plus **two guest-facing facts: Instagram and Plan**. Instagram is a handle the guest typed, Verified or Not verified. Plan is the subscription, Free or Mesita One. The guest app is the phone app (`apps/mobile`, Expo); the web guest app was deleted (MESITA-6289). The phone app's identity model is `features/identity/model.ts`.

**Where the account lives** (MESITA-5453). A guest is one `consumers` row: `id, created_at, deleted_at, first_name, last_name, full_name, phone, sex, birthday, birth_year, avatar_url, avatar_key, code, locale, pay_method, social_private, reservation_cap_override, is_test_guest, plan, plan_stripe_subscription, plan_livemode, plan_paid_until, plan_cancel_at_period_end`. A guest who saved an Instagram also has one `consumer_instagram` row (no row = no Instagram): `consumer_id, instagram_handle, instagram_handle_shown, instagram_followers_count, instagram_followers_emulated, instagram_verified_at, instagram_proved_at, instagram_synced_at, use_instagram_photo, instagram_photo_asked_at`. Both are Edge-Function only (RLS on, no policy). `_shared/consumers/consumer-doc.ts` is the one writer of both: `writeConsumer` takes one flat patch and splits it, through `consumer_write()`, in one transaction (the Instagram half first, so a refused handle writes nothing); `consumerSelect` and `foldInstagram` (`_shared/consumers/consumer-instagram.ts`, imported by consumer-doc.ts) read the pair as one flat row. `full_name` is derived from `first_name` and `last_name` by a trigger.

The other guest tables carry guest names: `consumer_stripe_customers` (one Stripe customer per guest and mode, used by cards and the plan), `consumer_suspensions`, `consumer_bill_closures` (recorded by `consumer_bill_closed()`; five closed bills at one place in 30 days suspend the guest). One old name is back: `guest_suspensions` is a read-only view over `consumer_suspensions`, readable by `service_role` only, so the frozen `consumer-web-*` functions that phone builds 11, 14 and 15 still call keep refusing a suspended guest (MESITA-6596); it is dropped with the old door (MESITA-5883). The member number comes from the sequence `consumer_code_seq` through `consumer_code_generate()`; admin Reset restarts it at 0000-0000.

**No operator screen edits a guest.** Admin's Guests page (once Manage › Guests) is deleted (MESITA-3846); Admin › People › Consumers only lists guests (`admin-consumers-list`), and so are the operator writers of Plan and the reservation cap. Nothing in any console sets a guest's Plan or cap.

**History.** Second Stage (the Bronze/Silver/Gold ladder, invite PINs, the Passport card, staff-facing identity) was cut on 2026-10-10 (history at `1305c4b2`). Class (Regular or VIP), invitation codes, VIP partners and Admin › VIP were deleted on 2026-12-03 (MESITA-5446). Diamond, Premium, Premier and Pro were earlier Plan words; Pro was renamed Mesita One on 2026-11-29 (MESITA-5167). The web guest app (`apps/web-consumer`) and its `/sign`, `/onboard` and `/me/*` pages were deleted (MESITA-6289); five Me pages and Me › Profile on the phone copy its last look.

## Topics

- [A. What the guest has](what-the-guest-has.md) — the member number, Plan, the reservation cap, the photo, the language
- [A1. Sign-in and onboarding](sign-in-and-onboarding.md) — Apple · Google · Phone, the second step, the phone number, onboarding, signed-out browsing, sign out
- [A2. The sign-in text message](sign-in-sms.md) — who sends the code, its delivery record, the per-number limit, error codes
- [A3. Instagram on the account](instagram.md) — the handle, Verified or Not verified, the switched-off DM proof, the photo permission
- [B. Me](me.md) — the ink card, the nine cells and the pages they open
- [C. What the server still holds](what-the-server-still-holds.md)
- [D. Data map and privacy](data-map-and-privacy.md)
- [E. An owner's claim on a place](owner-claim.md)
- [F. Me › Profile](profile.md)
