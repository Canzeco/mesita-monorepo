import { router, type Href } from "expo-router";

import { openBusinessClaim } from "./business-url";
import { getBoost, upgradeStart } from "./premier";

// HOME'S "UPGRADE YOUR PLACE" (MESITA-6469, pricing plan step 7; docs/premier/
// upgrade-via-claim.md). Once the guest picks their place,
// the press is consumer-premier-upgrade-start, which mints the upgrade flow:
//   claim   nobody owns the place: its claim, carrying ?flow=, and once the
//           claim is verified the tier, on the same flow
//   tier    the server always answers tier (MESITA-7313); the caller who
//           owns the place goes to its Upgrade page, with ?flow=. For an
//           unclaimed place Home's door still goes to the claim first,
//           carrying the flow
// Someone else's place throws place_managed_by_owner: the caller says it.

/** Where the Upgrade press on `placeId` goes next; throws the start's refusal. */
export async function openPlaceUpgrade(placeId: string): Promise<"claim" | "tier"> {
  const up = await upgradeStart(placeId);
  if (up.next === "tier") {
    const owner = await getBoost(placeId).then(
      (b) => b.owner,
      () => "you" as const,
    );
    if (owner === "you") {
      const q = up.flowId ? `?flow=${encodeURIComponent(up.flowId)}` : "";
      router.push(`/place/${encodeURIComponent(placeId)}/upgrade${q}` as Href);
      return "tier";
    }
  }
  openBusinessClaim(placeId, up.flowId);
  return "claim";
}
