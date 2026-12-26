# Instagram, for Social

A guest's Instagram handle exists for Social: it is how a Public adult shows other members who they are. Mesita never reads Instagram to save it; the handle is just what the guest typed. How it is saved, marked and (one day) proved is [Instagram on the account](../consumers/instagram.md); this file is only where it shows.

## How a member gets one

- **Sign-up asks for it** on onboarding's fourth and last step, optional, with Skip. It is saved **Not verified** and shared by default. A minor's handle never shows, because a minor is always Private ([Privacy levels](privacy-levels.md)).
- **The Rewards sign-up** offers it too, optional, on the last step of rewards.mesita.ai (MESITA-7770; [the guest's page](../rewards/guest-page.md)). Same door, same rules.
- **Me › Instagram** changes or removes it later.

## Where other members see it

Only a Public adult with a saved, shared handle shows one. Every member who can see Social sees the full handle; there is no "give to get" rule that hides handles from members without one.

- **Feed rows** put "@handle" first in the muted line under the sentence, before the time and distance ("@ana · 2h · 1.2 km"). No mark on a feed row ([The feed](the-feed.md)).
- **The person card** shows the handle with its mark, **Verified ✓** or **Not verified ?**, as a link that opens the account on Instagram ([The person card](person-card.md)).
- **The guest's own handle** shows on Me's card with its mark and opens Me › Instagram ([Me](../consumers/me.md)).
- **Signed-out visitors** never see a handle.

## The mark

Verified means Mesita's Instagram DM proved the account (`consumer_instagram.instagram_proved_at`). That DM is built but switched off (the `instagram_verification` flag), so in practice handles show Not verified. The server reads the proof per row with `withInstagramProof` (`_shared/social/place-activity-read.ts`); a failed read marks every handle Not verified and the feed still loads.

## What never shows

- **Follower counts**, on a face, a row or a card. The feed ranks a signed-in guest's events by one when there is one ([The feed](the-feed.md)) and never shows it; Mesita never reads a count from Instagram, so only counts already on a profile exist.
- **A masked handle.** The server never masks a handle: `handleLocked` is always false, kept only because the phone app's schema reads it (the app would drop a masked handle instead of drawing it).
- **The Instagram photo, unless the guest said yes.** Copying the profile photo is a separate permission, off by default ([Instagram on the account](../consumers/instagram.md)).
