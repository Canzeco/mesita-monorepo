import { z } from "zod";

import { callEdge, EdgeError } from "@/lib/edge";

// BUYING MESITA ONE (MESITA-6289, the deleted web guest app's lib/start-upgrade.ts and
// lib/api/plan.ts). Me › Plan and the reserve flow's Mesita One step both
// start Checkout here, each with its own return address (/me/plan, or the
// reserve screen with ?pro=1). consumer-plan-start decides everything; this
// only maps its replies. Stripe appends `plan={CHECKOUT_SESSION_ID}` on
// success; cancel comes back to the bare address.

/** consumer-plan-start's refusal codes, in the guest's words (catalog keys). */
const REFUSED: Record<string, string> = {
  already_pro: "me.plan.alreadyPro",
  not_subscribed: "me.plan.refused.not_subscribed",
  payment_pending: "me.plan.refused.payment_pending",
  stripe_unavailable: "me.plan.refused.stripe_unavailable",
};

/** A refusal's catalog key, or `fallback` for anything else. */
function planRefusalKey(err: unknown, fallback: string): string {
  if (err instanceof EdgeError && err.code && REFUSED[err.code]) return REFUSED[err.code];
  return fallback;
}

export type UpgradeResult =
  /** Go to Stripe Checkout. */
  | { kind: "checkout"; url: string }
  /** A cancelled Mesita One was turned back on: nothing to pay. */
  | { kind: "resumed" }
  /** Already on Mesita One (a stale read). */
  | { kind: "already_pro" }
  /** A catalog key to show. */
  | { kind: "error"; key: string };

/** consumer-plan-start: { url } | { resumed: true } | a refusal. */
export async function startPlan(returnUrl: string): Promise<UpgradeResult> {
  try {
    const res = await callEdge(
      "consumer-plan-start",
      { return_url: returnUrl },
      z.object({ url: z.string().url().optional().catch(undefined), resumed: z.boolean().optional().catch(undefined) }),
      { mutation: true },
    );
    if (res.url) return { kind: "checkout", url: res.url };
    return { kind: "resumed" };
  } catch (err) {
    if (err instanceof EdgeError && err.code === "already_pro") return { kind: "already_pro" };
    return { kind: "error", key: planRefusalKey(err, "me.plan.checkoutFailed") };
  }
}

/** consumer-plan-cancel: stops the renewal; the paid month runs out. */
export function cancelPlan(): Promise<{ paidUntil: string | null }> {
  return callEdge(
    "consumer-plan-cancel",
    {},
    z.object({ paid_until: z.string().nullable().catch(null) }),
    { mutation: true },
  ).then((r) => ({ paidUntil: r.paid_until }));
}
