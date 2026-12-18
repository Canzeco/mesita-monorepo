// The upgrade's funnel in funnel_events (funnel `upgrade`, MESITA-6467). Its
// claim gate left with the subscription path (MESITA-7313): anyone upgrades
// any place (MESITA-6931), so the claim steps come only from a flow a
// client still carries into a claim.
//
//   upgrade_started   consumer-premier-upgrade-start minted the flow for one
//                     signed-in user on one place
//   claim_started     business-place-code-call rang the place, or
//                     business-verification-request filed the hand check,
//                     with that flow in the body
//   claim_verified    the claim made the user the owner: the right code
//                     (business-place-code-check) or an approval
//                     (business-verification-decide). The flow is found by
//                     user and place (upgrade_claim_verified), so a claim with
//                     no flow writes nothing
//   checkout_started  written by nothing since the Premier doors stopped
//                     opening a subscription Checkout (MESITA-7311)
//   upgrade_paid      written by nothing since the subscription reservation
//                     that wrote it was dropped (MESITA-7317)
//
// A flow is accepted only when it was minted for the same signed-in user on
// the same place (upgrade_flow_check: not_yours · unknown_flow · wrong_place
// write nothing). Every step is best effort: a refused or failed step is
// logged and never fails the claim or the payment. One row per flow per step
// (funnel_events' unique key).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readOutcome } from "../core/rpc-outcome.ts";
import { isUuid } from "../places/place-id.ts";

const UPGRADE_STEPS = ["upgrade_started", "claim_started", "claim_verified", "checkout_started", "upgrade_paid"] as const;
type UpgradeStep = (typeof UPGRADE_STEPS)[number];

/** A flow_id a client sent: a uuid, else null. Pure. */
export function parseUpgradeFlow(raw: unknown): string | null {
  return isUuid(raw) ? raw.toLowerCase() : null;
}

export type FlowCheck = "ok" | "not_yours" | "unknown_flow" | "wrong_place" | "invalid" | "failed";

/** What the funnel needs from the database; `upgradeFunnel` is the real one. */
export type UpgradeFunnel = {
  /** Mints a flow and writes upgrade_started. The flow id, or null. */
  mint(userId: string, placeId: string): Promise<string | null>;
  /** May this user carry this flow for this place? Never throws. */
  check(flowId: string, userId: string, placeId: string): Promise<FlowCheck>;
  /** One later step; the funnel's code (`written`, `replayed`, a refusal,
   *  or `failed`). Never throws. */
  step(flowId: string, userId: string, step: Exclude<UpgradeStep, "upgrade_started">, placeId: string): Promise<string>;
  /** The claim made the user the owner: claim_verified on their open flow.
   *  Never throws. */
  verified(userId: string, placeId: string): Promise<string>;
};

function logRefused(step: string, detail: Record<string, unknown>, code: string): void {
  if (code !== "written" && code !== "replayed" && code !== "no_flow" && code !== "not_owner") {
    console.log(`[upgrade-funnel] ${step} refused`, JSON.stringify({ ...detail, code }));
  }
}

export function upgradeFunnel(admin: SupabaseClient, mintId: () => string = () => crypto.randomUUID()): UpgradeFunnel {
  return {
    async mint(userId, placeId) {
      const flowId = mintId();
      try {
        const { data, error } = await admin.rpc("funnel_step", {
          p_funnel: "upgrade",
          p_flow_id: flowId,
          p_user_id: userId,
          p_step: "upgrade_started",
          p_place_id: placeId,
          p_door: null,
        });
        if (error) throw new Error(error.message);
        const code = readOutcome(data).code;
        logRefused("upgrade_started", { flow_id: flowId, user_id: userId }, code);
        return code === "written" || code === "replayed" ? flowId : null;
      } catch (err) {
        console.error("[upgrade-funnel] upgrade_started failed", JSON.stringify({ flow_id: flowId, error: String(err) }));
        return null;
      }
    },

    async check(flowId, userId, placeId) {
      try {
        const { data, error } = await admin.rpc("upgrade_flow_check", { p_flow_id: flowId, p_user_id: userId, p_place_id: placeId });
        if (error) throw new Error(error.message);
        return (typeof data === "string" ? data : "failed") as FlowCheck;
      } catch (err) {
        console.error("[upgrade-funnel] check failed", JSON.stringify({ flow_id: flowId, error: String(err) }));
        return "failed";
      }
    },

    async step(flowId, userId, step, placeId) {
      try {
        const { data, error } = await admin.rpc("upgrade_funnel_step", { p_flow_id: flowId, p_user_id: userId, p_step: step, p_place_id: placeId });
        if (error) throw new Error(error.message);
        const code = readOutcome(data).code;
        logRefused(step, { flow_id: flowId, user_id: userId, place_id: placeId }, code);
        return code;
      } catch (err) {
        console.error(`[upgrade-funnel] ${step} failed`, JSON.stringify({ flow_id: flowId, error: String(err) }));
        return "failed";
      }
    },

    async verified(userId, placeId) {
      try {
        const { data, error } = await admin.rpc("upgrade_claim_verified", { p_user_id: userId, p_place_id: placeId });
        if (error) throw new Error(error.message);
        const code = readOutcome(data).code;
        logRefused("claim_verified", { user_id: userId, place_id: placeId }, code);
        return code;
      } catch (err) {
        console.error("[upgrade-funnel] claim_verified failed", JSON.stringify({ user_id: userId, place_id: placeId, error: String(err) }));
        return "failed";
      }
    },
  };
}

/** The outcome a claim EF answered, read from a copy of its Response. */
async function outcomeOf(res: Response): Promise<string | null> {
  if (res.status !== 200) return null;
  try {
    const body = await res.clone().json() as { ok?: unknown; outcome?: unknown };
    return body.ok === true && typeof body.outcome === "string" ? body.outcome : null;
  } catch {
    return null;
  }
}

/** claim_started after a claim EF answered one of `started` (the call rang,
 *  the request was filed), when the body named a flow. Answers `res` as is. */
export async function afterClaimStart(
  funnel: UpgradeFunnel,
  res: Response,
  input: { sentFlowId: unknown; userId: string; placeId: string; started: readonly string[] },
): Promise<Response> {
  const flowId = parseUpgradeFlow(input.sentFlowId);
  if (!flowId) return res; // a claim with no flow writes no row
  const outcome = await outcomeOf(res);
  if (outcome && input.started.includes(outcome)) await funnel.step(flowId, input.userId, "claim_started", input.placeId);
  return res;
}

/** claim_verified after a claim EF answered `verified`. Answers `res` as is. */
export async function afterClaimVerified(
  funnel: UpgradeFunnel,
  res: Response,
  input: { userId: string; placeId: string },
): Promise<Response> {
  if ((await outcomeOf(res)) === "verified") await funnel.verified(input.userId, input.placeId);
  return res;
}
