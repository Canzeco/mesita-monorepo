import { router, type Href } from "expo-router";

import { rememberTarget } from "@/features/auth";

/** "Is this your business?" (the place's three dots, Upgrade's owner box)
 *  opens Claim on the app's own Business side (docs/mobile-app/business-side.md). Signed out, sign-in
 *  comes back to it. */
export function openBusinessClaim(placeId: string, flowId?: string | null): void {
  // MESITA-6467: Upgrade's claim carries its flow, so a verified claim
  // continues to the tier.
  const href = `/business/claim/${encodeURIComponent(placeId)}${flowId ? `?flow=${encodeURIComponent(flowId)}` : ""}`;
  rememberTarget(href);
  router.push(href as Href);
}
