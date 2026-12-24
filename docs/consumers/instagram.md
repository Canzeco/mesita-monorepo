# Instagram on the account

A guest's Instagram is just a handle they typed. It is saved Not verified and never looked up: Mesita reads no profile, no photo and no follower count to save it. It exists for Social, where a Public adult's handle shows to other guests ([Privacy levels](../social/privacy-levels.md)). Proving a handle by Instagram message is built but switched off, and copying the Instagram profile photo is a separate yes the guest gives on Me › Instagram.

## The handle

- **Where it is set:** onboarding's optional last step ([Onboarding](../sign-in/onboarding.md)), the Rewards sign-up on the web ([the guest's page](../rewards/guest-page.md)) or Me › Instagram, whose round logo, like Me's Connect Instagram button, wears Instagram's own gradient (Pato, MESITA-7393).
- **The server door** is `consumer-instagram-claim` (`_shared/social/instagram-claim-actions.ts`), with five actions: `channel`, `set`, `disconnect`, `start_dm`, `dm_status`.
- **`set`** takes a username, `@username` or profile URL, normalized by `packages/place-profile/src/lib/instagram-handle.ts`: `@` and case dropped, letters, numbers, periods and underscores, 1 to 30 (the same rule is a CHECK on `consumer_instagram.instagram_handle`). Saving never reads the verification flag.
- **Shown by default:** `consumer_instagram_set_handle` saves `instagram_handle_shown` true. Whether other guests see it is still the privacy level's call: a Private guest, a minor or a guest with no year of birth never shows it. A handle another account has proved is saved hidden.
- **Two guests may save the same handle.** Only a proof takes it off the other account: the `consumer_instagram_reset` trigger makes a new handle lose its proof, its photo yes and any pending code, and keeps a handle someone else proved from ever showing.
- **`instagram_verified_at`** is when the handle was saved (a CHECK requires it for every handle). The proof is `instagram_proved_at`.
- **Followers are never read from Instagram.** `instagram_followers_count` exists only together with `instagram_synced_at` (CHECK `consumer_instagram_follower_stamp_check`), so a handle saved now has none; the only counts are old ones. The Social feed ranks by them when there are any ([The feed](../social/the-feed.md)); the likes preview does not.
- **`disconnect`** (Remove) takes the handle, its pending code and its proof off the account.

## The mark: Verified or Not verified

Two states, nothing between. `InstagramMark` (`apps/mobile/shared/src/components/instagram-mark.tsx`) is a small circle beside the handle: a black ✓ for Verified, a dark grey ? for Not verified, the same on Me › Instagram's white tag. Tapping it explains it: "Mesita has confirmed that this Instagram account belongs to this Mesita profile." or "Mesita hasn't confirmed that this Instagram account belongs to this Mesita profile." It speaks of the owner, never of Instagram's own blue check (Pato, MESITA-7400).

- It sits where the handle is the subject: Me's top card, Me › Instagram and Social's person card. Social's feed rows show no mark.
- Verified means `instagram_proved_at` is set. Social's functions (`consumer-activity-list`, `consumer-person-get`) read it through `withInstagramProof` (`_shared/social/place-activity-read.ts`) as `person.instagramVerified`; a failed read shows Not verified.

## Verifying is switched off

The message proof runs only when the four secrets `META_IG_APP_SECRET`, `META_IG_VERIFY_TOKEN`, `META_IG_ACCESS_TOKEN`, `META_IG_USERNAME` are set **and** the feature flag `instagram_verification` is on (`_shared/core/flags.ts`; a key in `app_config.feature_flags`, changed only by a migration). The flag is off.

- **While off:** `channel` answers `"off"`; `start_dm` and `dm_status` answer 409 `dm_unavailable` and write nothing. Me › Instagram shows no Verify button, only "Verification is coming soon. Your handle is saved and shows on your public profile."
- `webhook-instagram-message` still answers Meta 200 (Meta retries otherwise) and proves nothing; it logs `instagram_dm` with outcome `verification_off`.
- Accounts proved before keep `instagram_proved_at` and their ✓.

**What waits for the flag:**

- **The code** (`start_dm`): a fresh 15-minute, single-use code tied to the guest and the handle. Me › Instagram shows it with a link to Mesita's Instagram chat, and polls `dm_status` (`pending`, `wrong_account`, `expired`, `none`).
- **The webhook** (`_shared/social/instagram-dm-proof.ts`, gated by Meta's `X-Hub-Signature-256`) finds the claim by its code, asks Meta's User Profile API who sent it (the username only), and `consumer_instagram_prove` grants the ✓ only for the matching account. A wrong account or an expired code changes nothing. Mesita never messages anyone first, and the access token travels in the Authorization header, never a URL.
- **The token stays alive:** Instagram's long-lived token lasts 60 days, so `META_IG_ACCESS_TOKEN` is only the seed. pg_cron's `refresh-instagram-token` calls `cron-instagram-token-refresh` every Monday; it stores the new token in `meta_instagram_token` (one row, Edge-Function only, kept by the admin reset), which the webhook reads first.

## The photo is a permission

"Use my Instagram photo" is off by default (`use_instagram_photo` false). A changed handle resets it, and only a guest surely 18 or over can say yes: the server saves a minor's yes as false.

- **On Me › Instagram** the Profile photo row, "Use my Instagram photo", opens a window (`InstagramPhotoAsk`) that says what happens: Mesita copies @handle's public profile picture as the Mesita photo, it replaces the current one, and other guests see it. Each confirmed tap is a new yes.
- **`consumer-profile-update`** then stamps `instagram_photo_asked_at`, saves the yes and, in the background, reads the picture through Apify's Instagram profile actor (`_shared/social/instagram-photo-store.ts`) and stores it at `consumer-avatars/<avatar_key>/instagram-photo-<ms>`. This works while `APIFY_KEY` is set; no verification is needed.
- **Once an hour:** a second yes within 60 minutes is 429 `photo_too_soon` ("You can use your Instagram photo again in N min."). The stamp is one conditional update (`claimInstagramPhotoAsk` in `consumer-doc.ts`) that writes only while the old stamp is empty or an hour old, so of several taps at once one starts the paid read and the rest get the 429. A save that then fails puts the old stamp back.
- **At a message proof** the picture can also be copied from Meta's CDN, only while the secret `INSTAGRAM_PHOTO_COPY` is exactly `on`. Turning that on needs a `decision:` citing Meta's terms on storing profile pictures. Results log `ig_photo_copied` or `ig_photo_copy_failed` with a `reason`.
- A no never takes the current photo down.

How Instagram shows in Social is [Instagram for Social](../social/instagram-for-social.md).
