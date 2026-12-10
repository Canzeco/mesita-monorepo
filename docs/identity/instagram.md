# A3. Instagram on the account

**Instagram is just a handle** (MESITA-4858, MESITA-5296). A guest saves one at onboarding or on **Me › Instagram**; it is saved Not verified and never looked up: no scrape, no photo and no follower count is read. It exists for Social: a Public adult's handle shows to other guests (Docs › Social › [Privacy levels](../social/privacy-levels.md)). There is no VIP and no follower threshold anywhere.

## The handle

- **The server door** is `consumer-instagram-claim` (`_shared/social/instagram-claim-actions.ts`): `channel`, `set` (a username, @username or profile URL, normalized by `packages/place-profile/src/lib/instagram-handle.ts`: `@` and case dropped, letters, numbers, periods and underscores, up to 30), `disconnect`, `start_dm`, `dm_status`. Saving a handle never reads the verification flag.
- **Shared by default** (MESITA-6264): `consumer_instagram_set_handle` writes `instagram_handle_shown` true. A guest under 18 or with no birth year, a guest who chose Private, or a handle another account proved, is saved hidden.
- **The reset rule** is the `consumer_instagram_reset` trigger on `consumer_instagram`: a new handle loses its proof, its photo yes and any pending code, and a handle another account proved never shows. Two guests can save the same handle; only a proof takes it off the other account.
- `instagram_verified_at` is when the handle was saved; a handle is never stored without it (a CHECK). The proof is `consumer_instagram.instagram_proved_at`.
- **Followers** are never read from Instagram. `instagram_followers_count` is stored only with `instagram_synced_at` (CHECK `consumer_instagram_follower_stamp_check`), so a handle saved now has none; the only counts are ones already on a profile. Only the backend likes ranking reads them (Docs › Social › [The likes preview on Home](../social/likes-preview-on-home.md)).
- **Remove** (`disconnect`) takes the handle, its pending code and its proof off the account.

## The mark: Verified or Not verified

**Two states, nothing in between** (MESITA-5296, MESITA-5341). `InstagramMark` (`apps/mobile/src/components/instagram-mark.tsx`) is a circle the Instagram badge's size: a black ✓ for Verified, a grey ? for Not verified; on Me's ink card Verified flips to a white circle with an ink ✓. Tapping it explains it: "This Instagram account is verified on Mesita: its owner proved it by message." or "This Instagram account hasn't been verified. Anyone can type a handle."

- It sits beside the handle where the handle is the subject: Me's ink card, Me › Instagram and Social's person card. **Social's feed rows show no mark.**
- Verified means a DM proved the account (`instagram_proved_at`). Social's Edge Functions (`consumer-activity-list`, `consumer-person-get`) read it through `withInstagramProof` (`_shared/social/place-activity-read.ts`) as `person.instagramVerified`; a failed read shows Not verified.

## Verifying is switched off

**The DM proof sits behind the feature flag `instagram_verification`, off** (MESITA-5750; `_shared/core/flags.ts`, a key in `app_config.feature_flags` changed only by a migration; read off on production 2026-12-09). Verifying is live only when the four `META_IG_*` secrets (`META_IG_APP_SECRET`, `META_IG_VERIFY_TOKEN`, `META_IG_ACCESS_TOKEN`, `META_IG_USERNAME`) are set **and** the flag is on.

- **Off:** `channel` answers `"off"`; `start_dm` and `dm_status` answer 409 `dm_unavailable` without writing a claim row. Me › Instagram shows no Verify button, only "Verification isn't available yet. Your handle is saved." A guest already waiting on a code sees the wait stop at the next `dm_status` read.
- `webhook-instagram-message` keeps receiving and answering 200 (Meta retries otherwise) and proves nothing: no claim is read, Meta is not asked, no DM is answered (logged as `instagram_dm` outcome `verification_off`).
- Accounts proved earlier keep their `instagram_proved_at` and their ✓ (on 2026-12-04: none).

**What stays built** for the day the flag goes on, unchanged:

- **The DM code** (`start_dm`): a fresh 15-minute, single-use code tied to the guest and the handle. Me › Instagram shows it and a link to Mesita's Instagram chat; the app polls `dm_status` (`pending`, `wrong_account`, `expired`, `none`).
- **The webhook** (`_shared/social/instagram-dm-proof.ts`, gated by Meta's `X-Hub-Signature-256`) finds the claim by its code, asks Meta's User Profile API who sent it (the username; never the follower count), and `consumer_instagram_prove` grants the ✓ only for the matching account; a wrong account or an expired code changes nothing. Mesita never messages anyone first. The access token travels in the Authorization header, never a URL.
- **The token stays alive:** Instagram's long-lived token lasts 60 days, so `META_IG_ACCESS_TOKEN` is only the seed. pg_cron calls `cron-instagram-token-refresh` weekly; it stores the refreshed token in `meta_instagram_token` (one row, Edge-Function only, kept by `admin_reset_preserve`), which the webhook reads first.

## The photo is a permission

**"Use my Instagram photo" is off by default** (MESITA-5233, MESITA-5342). `consumer_instagram.use_instagram_photo` defaults to false; a changed handle resets it; only a guest who is surely an adult can say yes (the server forces a minor's yes to false).

- **On Me › Instagram** a grey "Use my Instagram photo" button asks first in a window (`InstagramPhotoAsk`): Mesita copies @handle's public profile picture as the Mesita photo, it replaces the current one, and other guests see it. Each confirmed tap says yes again.
- `consumer-profile-update` then stamps `instagram_photo_asked_at`, saves the yes and, in the background, reads the picture through Apify's instagram-profile-scraper (`_shared/social/instagram-photo-store.ts`) and stores it as `consumer-avatars/<avatar_key>/instagram-photo-<ms>` (the folder is the guest's random `avatar_key`, MESITA-6174). This works while `APIFY_KEY` is set; no verification is needed.
- **Once an hour:** a second yes within 60 minutes is a 429 `photo_too_soon` ("You can use your Instagram photo again in N min."). The stamp is one conditional update (`claimInstagramPhotoAsk` in `consumer-doc.ts`, MESITA-6597): it writes only while the old stamp is empty or an hour old, so of several taps sent at once one starts the paid Apify read and the rest get the 429. A save that then fails puts the old stamp back.
- **At a DM check** the picture is also copied, with the yes, only while the secret `INSTAGRAM_PHOTO_COPY=on` (exactly `on`), from Meta's CDN only, after the DM reply. Turning that on needs a `decision:` citing Meta's terms on storing `profile_pic`, the live `META_IG_*` secrets, and a test guest showing `ig_photo_copied` in function_logs; failures log `ig_photo_copy_failed` with a `reason`.
- A no never takes the current picture down (MESITA-4349).

**History.** A typed handle once triggered an Apify scrape of followers and photo (`consumer-web-lookup-instagram`, MESITA-3039), a bio code proved ownership (MESITA-2461), followers decided VIP, and a "Show my handle" opt-in gated the handle (MESITA-4659). All are gone: the scrape and bio code by MESITA-4858 (2026-11-24), VIP by MESITA-5446 (2026-12-03), the opt-in by MESITA-6264 (2026-12-06).
