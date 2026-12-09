# Instagram is back, for Social

Pato, 2026-11-29 (MESITA-5222): "Include Instagram again. just for the social discovery. When new users signs, ask for instagram." A guest's Instagram handle exists for Social; how it is saved, marked and (one day) verified is Identity › [Instagram on the account](../identity/instagram.md).

- **Sign-up asks for it**: onboarding's fourth step, optional, with Skip. Saved Not verified and shared by default (MESITA-6264); under 18 it never shows. Nothing is looked up.
- **Two levels**: Private · Public (MESITA-6264). A Public adult with a saved handle shows it, verified or not ([Privacy levels](privacy-levels.md)).
- **Where others see it**:
  - **Feed rows** show "@handle" first in the muted line, before the time ("@ana · 🕒 2h · 1.2 km"), and **no mark** ([The feed](the-feed.md)).
  - **The person card** shows the handle with its mark, Verified ✓ or Not verified ?, as a link to the account on Instagram ([The person card](person-card.md)).
- **Every member who sees Social sees the full handle** (MESITA-4858): there is no give-to-get masking. The server can still mask a handle (`handleLocked`, "per\*\*\*"); the app never draws a masked one.
- **The guest's own handle** shows on Me's ink card with its mark, and opens Me › Instagram (Identity › [Me](../identity/me.md)).
- **The photo is a permission**, off by default (MESITA-5233, MESITA-5342): see Identity › Instagram on the account.
- **Never on screen:** follower counts, on a face, a row or a card. A count already on a profile is read only by the backend likes ranking ([The likes preview on Home](likes-preview-on-home.md)). VIP and its crown were deleted on 2026-12-03 (MESITA-5446).
