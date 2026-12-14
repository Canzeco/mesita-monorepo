"use server";

// Admin › Pricing › Add and upgrade funnels (MESITA-6474): a thin wrapper
// over admin-pricing-funnel, read-only. The server counts; this carries the
// answer.

import type { ActionResult } from "@/lib/action-result";
import { efInvoke } from "@/lib/supabase-ef";
import type { PricingFunnel } from "./funnel-rules";

export async function getPricingFunnel(): Promise<ActionResult<{ funnel: PricingFunnel }>> {
  const r = await efInvoke<PricingFunnel & { ok: true }>("admin-pricing-funnel", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, funnel: r.data };
}
