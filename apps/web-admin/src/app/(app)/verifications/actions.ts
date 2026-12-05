"use server";

// Manage › Verifications (MESITA-5699): a thin wrapper over
// admin-verifications-list (MESITA-5674). Read-only; deciding is
// business-verification-decide, on the place's Admin tab.

import { efInvoke } from "@/lib/supabase-ef";

// The one PendingVerification type (MESITA-5909): the Edge Function's own,
// from a module that imports nothing, so this file never copies its fields.
import type { PendingVerification } from "../../../../../../supabase/supabase/functions/_shared/business/pending-verification";

export type { PendingVerification };

/** The queue, whether more wait past what it shows, and when it was read
 *  (epoch ms), so the page measures each wait against one clock. */
export async function listVerifications(): Promise<
  { ok: true; pending: PendingVerification[]; more: boolean; readAt: number } | { ok: false; error: string }
> {
  const r = await efInvoke<{ pending?: PendingVerification[]; more?: boolean }>("admin-verifications-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, pending: r.data.pending ?? [], more: r.data.more === true, readAt: Date.now() };
}
