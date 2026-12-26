# Claims from the guest app

Most owners first meet Mesita as guests. The guest surfaces therefore carry a way into the claim: a "Claim this business" row on every place, and the Upgrade page, which sends someone who wants to promote an unowned place through the claim first. All of them land on the same claim screen in Mesita Business ([The claim screens](the-claim-screens.md)); the guest app itself never writes a seat.

## The entry points

- **Phone app, a place's three dots.** The sheet on the place screen has **Claim this business**, "Is this place yours? Manage it on Mesita" (`apps/mobile/shared/src/features/place/components/more-sheet.tsx`). It calls `openBusinessClaim` (`apps/mobile/shared/src/features/place/business-url.ts`), which opens `/business/claim/<place id>` on the same app's Business side. The address is remembered first, so a signed-out guest signs in and comes back to it.
- **Phone app, the Upgrade page's owner box.** When the place has no owner, or the guest owns it, the box is a link to the same claim. When someone else owns it, the box is not a link.
- **Phone app, links.** A `business.mesita.ai/claim/<id>` address opened on the phone maps to `/business/claim/<id>` (`apps/mobile/shared/src/features/auth/links.ts`).
- **Guest web.** On mesita.ai, a Mesita place's more menu has **Claim this business**, "Is this place yours? Manage it on Mesita" (`apps/web-landing/src/components/guest/place/PlaceMoreMenu.tsx`), which opens `https://business.mesita.ai/claim/<place id>` in a new tab (`businessClaimHref` in `place-links.ts`; `NEXT_PUBLIC_BUSINESS_URL` overrides the host). A Google-only card has no Mesita id and offers no claim.

Business accepts only an account with a Google identity. On the phone, a guest signed in with Apple or a phone number is asked to link Google to the same account before the claim opens, so the guest and the owner stay one person ([Mobile app › The Business side](../mobile-app/business-side.md)). On the web, business.mesita.ai has its own Google sign-in ([Sign-in](../sign-in/README.md)).

## Claims that Upgrade starts

Upgrade sells Premier to a place's owner. When a guest asks to upgrade a place nobody owns, `consumer-premier-upgrade-start` answers `next: "claim"` with a fresh `flow_id`, and the phone opens the claim with `?flow=<id>`. The claim then carries that flow:

- `business-place-code-call` and `business-verification-request` take `flow_id`. A call that rings (or would ring, in test mode) or a request that is filed writes the step `claim_started` on the flow.
- The claim that makes the guest the **owner** (a right code, or an approval as owner) writes `claim_verified`. The flow is found by person and place, so the approval writes it even though staff make it days later.
- A flow that belongs to another person or another place writes nothing, and the claim goes on. A failed write never fails the claim.

The steps live in `_shared/premier/upgrade-funnel.ts`. After a verified claim with a flow, the claim's success panel shows **Choose a plan** first: on the web it goes to the place's Premier page with the flow; on the phone it returns to the guest app's Upgrade page for the place (`/place/<id>/upgrade?flow=<id>`). The web claim page sends someone who already owns the place straight to the Premier page with the flow. The rest of the upgrade is [Premier › Upgrade through the claim](../premier/upgrade-via-claim.md).
