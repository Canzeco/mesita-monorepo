// Joining Referrals (MESITA-6280, MESITA-7132): making a code writes the
// guest's partners row. It needs no bank account and no Stripe. This is the
// partners table's one writer (write-surface.test.ts).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { type PartnerRow, readPartner } from "./reads.ts";

/** The guest's partners row, written first when there is none. Two first taps
 *  at once: the unique consumer_id keeps one row, and both read it back.
 *  "no_profile" when the guest has no consumers row yet (partners.consumer_id
 *  points at public.consumers). Throws on a failed read or write. */
export async function ensurePartner(admin: SupabaseClient, consumerId: string): Promise<PartnerRow | "no_profile"> {
  const found = await readPartner(admin, consumerId);
  if (found) return found;
  const { error } = await admin.from("partners").upsert({ consumer_id: consumerId }, { onConflict: "consumer_id", ignoreDuplicates: true });
  if (error) {
    if ((error as { code?: string }).code === "23503") return "no_profile";
    throw new Error(`partners insert: ${error.message}`);
  }
  const partner = await readPartner(admin, consumerId);
  if (!partner) throw new Error("partners: the row just written could not be read");
  return partner;
}

/** The answer of a guest who cannot join yet: no consumers row. */
export function partnerNoProfile(): Response {
  return json({ ok: false, code: "no_profile", error: "Finish setting up your Mesita account first" }, 409);
}
