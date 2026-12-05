"use server";

// Manage › Verifications (MESITA-5699): a thin wrapper over
// admin-verifications-list (MESITA-5674). Read-only; deciding is
// business-verification-decide, on the place's Admin tab.

import { efInvoke } from "@/lib/supabase-ef";

/** One pending request as admin-verifications-list returns it. */
export type PendingVerification = {
  id: string;
  place_id: string;
  place_name: string | null;
  consumer_id: string;
  name: string;
  role: string;
  /** The WhatsApp number to write to; null on older requests. */
  contact: string | null;
  note: string | null;
  created_at: string;
  phone: string | null;
  instagram_handle: string | null;
  member_number: string | null;
};

/** The queue and when it was read (epoch ms), so the page measures each wait
 *  against one clock. */
export async function listVerifications(): Promise<
  { ok: true; pending: PendingVerification[]; readAt: number } | { ok: false; error: string }
> {
  const r = await efInvoke<{ pending?: PendingVerification[] }>("admin-verifications-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, pending: r.data.pending ?? [], readAt: Date.now() };
}
