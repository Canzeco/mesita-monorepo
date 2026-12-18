"use server";

// Revisions › Verifications (MESITA-5699): a thin wrapper over
// admin-verifications-list (MESITA-5674). Read-only; deciding is
// business-verification-decide, on the place's Admin tab.

import { efInvoke } from "@/lib/supabase-ef";

// The one PendingVerification type (MESITA-5909): the Edge Function's own,
// from a module that imports nothing, so this file never copies its fields.
import type { PendingVerification } from "../../../../../../supabase/supabase/functions/_shared/business/pending-verification";

export type { PendingVerification };

/** One request already approved or rejected, as admin-verifications-list
 *  answers its newest 50 (MESITA-7323). */
export type DecidedVerification = {
  id: string;
  place_id: string;
  place_name: string | null;
  name: string;
  role: string;
  status: "approved" | "rejected";
  reviewer_email: string | null;
  decision_note: string | null;
  decided_at: string;
};

/** The queue, whether more wait past what it shows, and when it was read
 *  (epoch ms), so the page measures each wait against one clock. */
export async function listVerifications(): Promise<
  { ok: true; pending: PendingVerification[]; more: boolean; decided: DecidedVerification[]; readAt: number } | { ok: false; error: string }
> {
  const r = await efInvoke<{ pending?: PendingVerification[]; more?: boolean; decided?: DecidedVerification[] }>("admin-verifications-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, pending: r.data.pending ?? [], more: r.data.more === true, decided: r.data.decided ?? [], readAt: Date.now() };
}
