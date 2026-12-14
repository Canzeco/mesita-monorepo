// consumer-premier-upgrade-start's work (MESITA-6467, pricing plan step 4):
// an Upgrade press on a place. It says what comes next and mints the flow the
// claim and the Checkout carry (upgrade-funnel.ts).
//
//   the caller owns the place        next "tier": choose Pro or Max and pay
//   nobody owns it                   next "claim": claim it first; once the
//                                    claim is verified the app continues to
//                                    the tier with the same flow. While the
//                                    premier_subscriptions flag is off the
//                                    one-time sponsor sale still runs, so
//                                    next is "tier"
//   someone else owns it             403 place_managed_by_owner, no flow,
//                                    nothing to buy; while the one-time
//                                    sale runs (flag off) next is "tier"
//                                    for every place (MESITA-6931)
//
// The flow is minted (upgrade_started) only for "tier" and "claim". A flow
// that could not be written answers flow_id null: the upgrade still goes on,
// untracked.

import { json } from "../core/http.ts";
import type { ManagerRow } from "../business/place-access.ts";
import type { RefillCheck } from "./premier-purchase.ts";
import { REFILL_REFUSED } from "./premier-purchase.ts";
import { placeManagedByOwner, type UpgradeFunnel, upgradeNext } from "./upgrade-funnel.ts";

export type UpgradeStartDeps = {
  place: (placeId: string) => Promise<RefillCheck>;
  seats: (placeId: string) => Promise<ManagerRow[]>;
  claimGated: () => Promise<boolean>;
  funnel: UpgradeFunnel;
  now: () => number;
};

const PLACE_REFUSALS = new Set(["not_found", "archived", "unlisted"]);

export async function startUpgrade(deps: UpgradeStartDeps, userId: string, placeId: string): Promise<Response> {
  const check = await deps.place(placeId);
  if (check.result !== "ok" && PLACE_REFUSALS.has(check.code ?? "")) {
    return json({ ok: false, code: check.code, error: REFILL_REFUSED[check.code!] });
  }
  const next = upgradeNext(await deps.seats(placeId), userId, await deps.claimGated(), deps.now());
  if (next === "managed") return placeManagedByOwner();
  const flowId = await deps.funnel.mint(userId, placeId);
  console.log("[consumer-premier-upgrade-start]", JSON.stringify({ place_id: placeId, next, tracked: flowId !== null }));
  return json({ ok: true, next, flow_id: flowId });
}
