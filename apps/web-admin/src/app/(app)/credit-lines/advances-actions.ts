"use server";

// Approvals › All places › Manage › Advances (MESITA-7725). The four Special
// doors of MESITA-7718; types mirror
// supabase/functions/_shared/admin/special-advances.ts. None moves money: each
// stores what Mesita already paid by bank. While the `special_vouchers` flag
// is off every door answers special_off and the page draws no Advances.

import { efInvoke } from "@/lib/supabase-ef";
import type { AdvancesData, LimitDetail, RecordBody, SettleBody, StatusBody } from "./advances-model";

type Refusal = { ok: false; error: string; code?: string | null };
type Result<T> = ({ ok: true } & T) | Refusal;

/** One place's advances, its Future Sales capacity and what is owed either way,
 *  through "admin-special-advances-list". Read only. */
export async function readAdvances(placeId: string): Promise<Result<{ data: AdvancesData }>> {
  const r = await efInvoke<Partial<AdvancesData>>("admin-special-advances-list", { place_id: placeId });
  if (!r.ok) return { ok: false, error: r.error, code: r.code };
  return {
    ok: true,
    data: {
      flag_on: r.data.flag_on === true,
      collect_special_share: r.data.collect_special_share === true,
      places: r.data.places ?? [],
      advances: r.data.advances ?? [],
    },
  };
}

/** Stores an advance Mesita already paid, through
 *  "admin-special-advance-record". The body is sent as built
 *  (advances-model.ts recordRequest). A face that does not fit answers
 *  special_limit_exceeded with the room there is, in `limit`. `unknown`: no
 *  answer or a server failure, so it may have been stored all the same. */
export async function recordAdvance(body: RecordBody): Promise<{ ok: true } | (Refusal & { limit?: LimitDetail; unknown: boolean })> {
  const r = await efInvoke<unknown>("admin-special-advance-record", body);
  if (r.ok) return { ok: true };
  const limit = r.code === "special_limit_exceeded" && r.data && typeof r.data === "object" ? (r.data as LimitDetail) : undefined;
  return { ok: false, error: r.error, code: r.code, limit, unknown: r.status === 0 || r.status >= 500 };
}

/** Pauses, resumes or closes one advance, through
 *  "admin-special-advance-status". Closing is final. */
export async function setAdvanceStatus(body: StatusBody): Promise<Result<Record<never, never>>> {
  const r = await efInvoke<unknown>("admin-special-advance-status", body);
  return r.ok ? { ok: true } : { ok: false, error: r.error, code: r.code };
}

/** Stores that Mesita returned to the place the share it owed back on one
 *  purchase, through "admin-special-share-settle". Refused with
 *  amount_changed when what is owed is no longer `expected_cents`. */
export async function settleShareReturn(body: SettleBody): Promise<Result<{ settled_cents: number | null }>> {
  const r = await efInvoke<{ settled_cents?: number }>("admin-special-share-settle", body);
  return r.ok ? { ok: true, settled_cents: typeof r.data.settled_cents === "number" ? r.data.settled_cents : null } : { ok: false, error: r.error, code: r.code };
}
