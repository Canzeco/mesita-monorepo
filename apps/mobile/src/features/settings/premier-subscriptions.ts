import { z } from "zod";

import { callEdge } from "@/lib/edge";

// ME › PLAN › PREMIER (MESITA-6473): the Premier subscriptions the guest pays
// for a place (consumer-premier-subscriptions-list) and their renewal toggle
// (consumer-premier-renewal, MESITA-6468: {place_id, action}). The server decides who steers renewal: the
// payer until someone else holds the place's owner seat, then the owner
// ("Managed by the owner"). While premier_subscriptions is off the list is
// empty and the box is not drawn. Labelled "Premier Pro" / "Premier Max",
// never bare Pro or Max, which are not the guest's own Mesita One.

const row = z.object({
  id: z.string(),
  place_id: z.string(),
  place_name: z.string().nullable().catch(null),
  tier: z.union([z.literal(1), z.literal(2)]),
  status: z.enum(["active", "past_due", "scheduled"]).catch("active"),
  renews: z.boolean().catch(true),
  period_end: z.string().nullable().catch(null),
  managed_by_owner: z.boolean().catch(true),
  can_toggle: z.boolean().catch(false),
});

export type PremierSubscriptionRow = z.infer<typeof row>;

const list = z.object({ enabled: z.boolean().catch(false), subscriptions: z.array(row).catch([]) });

export async function listPremierSubscriptions(signal?: AbortSignal): Promise<PremierSubscriptionRow[]> {
  const d = await callEdge("consumer-premier-subscriptions-list", {}, list, { signal });
  return d.enabled ? d.subscriptions : [];
}

/** The place's paid row is the one renewal-control.ts steers, so the door
 *  takes the place, not the row. */
export async function setPremierRenewal(placeId: string, renew: boolean): Promise<{ renews: boolean }> {
  const action = renew ? "renewal_on" : "renewal_off";
  return await callEdge("consumer-premier-renewal", { place_id: placeId, action }, z.object({ renews: z.boolean().catch(!renew) }), {
    mutation: true,
  });
}

/** "Premier Pro" / "Premier Max": a product name, English always. */
export const premierName = (tier: 1 | 2) => (tier === 2 ? "Premier Max" : "Premier Pro");
