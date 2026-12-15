import { openOtherApp } from "@/lib/other-app";

/** "Is this your business?" (the place's three dots, Upgrade's owner box)
 *  opens Claim in the Mesita Business app when it is installed, else on
 *  business.mesita.ai (docs/mobile-app/two-apps.md). */
export function openBusinessClaim(placeId: string, flowId?: string | null): void {
  // MESITA-6467: Upgrade's claim carries its flow, so a verified claim
  // continues to the tier.
  const id = encodeURIComponent(placeId);
  const flow = flowId ? `?flow=${encodeURIComponent(flowId)}` : "";
  void openOtherApp(`/business/claim/${id}${flow}`, `https://business.mesita.ai/claim/${id}${flow}`);
}
