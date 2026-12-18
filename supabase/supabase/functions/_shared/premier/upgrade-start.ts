// consumer-premier-upgrade-start's work (MESITA-6467, pricing plan step 4):
// an Upgrade press on a place. It mints the flow the Checkout carries
// (upgrade-funnel.ts) and always answers next "tier": the one-time year is
// sold to anyone, for any place, claimed or not (MESITA-6931). The claim
// gate ("claim", 403 place_managed_by_owner) left with the subscription
// path (MESITA-7313).
//
// A flow that could not be written answers flow_id null: the upgrade still
// goes on, untracked.

import { json } from "../core/http.ts";
import type { RefillCheck } from "./premier-purchase.ts";
import { REFILL_REFUSED } from "./premier-purchase.ts";
import type { UpgradeFunnel } from "./upgrade-funnel.ts";

type UpgradeStartDeps = {
  place: (placeId: string) => Promise<RefillCheck>;
  funnel: UpgradeFunnel;
};

const PLACE_REFUSALS = new Set(["not_found", "archived", "unlisted"]);

export async function startUpgrade(deps: UpgradeStartDeps, userId: string, placeId: string): Promise<Response> {
  const check = await deps.place(placeId);
  if (check.result !== "ok" && PLACE_REFUSALS.has(check.code ?? "")) {
    return json({ ok: false, code: check.code, error: REFILL_REFUSED[check.code!] });
  }
  const flowId = await deps.funnel.mint(userId, placeId);
  console.log("[consumer-premier-upgrade-start]", JSON.stringify({ place_id: placeId, next: "tier", tracked: flowId !== null }));
  return json({ ok: true, next: "tier", flow_id: flowId });
}
