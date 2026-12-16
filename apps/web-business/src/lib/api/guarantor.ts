"use server";

// The guarantor's link (MESITA-7125): made by the owner, or replaced. The
// server answers it once and keeps only its hash.

import { type Result, fail } from "@/lib/api/core";
import { type Guarantor, readGuarantor } from "@/lib/guarantor";
import { efInvoke } from "@/lib/supabase-ef";

export async function createGuarantorLink(placeId: string): Promise<Result<{ url: string; guarantor: Guarantor | null }>> {
  const r = await efInvoke<{ url: string; guarantor: unknown }>("business-guarantor-link-create", { place_id: placeId });
  return r.ok ? { ok: true, data: { url: r.data.url, guarantor: readGuarantor(r.data.guarantor) } } : fail(r);
}
