"use server";

// Security › Limits (MESITA-5756; MESITA-4899 before it). Limits are read
// from admin-limits-list and one number or switch is saved through
// admin-limit-set (MESITA-5736): the save lands only on the version the page
// read, else 409 and the page asks for a reload. Suspension, the strictest
// limit, keeps admin-security-list and admin-consumer-reinstate.

import { efInvoke } from "@/lib/supabase-ef";

export type Suspension = { id: string; guest: string; place: string | null; closures: number; suspended_at: string; reinstated_at: string | null };
export type Closure = { id: string; guest: string; place: string | null; created_at: string };

/** One limit as admin-limits-list answers it. `max`, `window_seconds`,
 *  `enabled` and `updated_at` are null when the key has no row yet. */
export type AdminLimit = {
  key: string;
  name: string;
  max: number | null;
  window_seconds: number | null;
  /** The window in words when it is not a rolling one ("calendar month",
   *  MESITA-7158); absent from a server that does not send it yet. */
  window?: string | null;
  enabled: boolean | null;
  updated_at: string | null;
  ceiling: number;
  hits_24h: number;
  hits_7d: number;
};

/** One refused take: which limit, when, and the subject as stored (an id or a hash). */
export type LimitHit = { key: string; at: string; subject: string };

/** The saved row admin-limit-set answers. */
type SavedLimit = { key: string; max: number; window_seconds: number; enabled: boolean; updated_at: string };

/** A list's cap as the server says it; null from a server that does not
 *  (MESITA-6015), so the page never prints a number of its own. */
const capOf = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);

export async function listSecurity(): Promise<
  | { ok: true; suspensions: Suspension[]; closures: Closure[]; closuresCap: number | null; suspensionsCap: number | null; suspensionsCapped: boolean }
  | { ok: false; error: string }
> {
  const r = await efInvoke<{
    suspensions?: Suspension[];
    closures?: Closure[];
    closuresCap?: unknown;
    suspensionsCap?: unknown;
    suspensionsCapped?: unknown;
  }>("admin-security-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return {
    ok: true,
    suspensions: r.data.suspensions ?? [],
    closures: r.data.closures ?? [],
    closuresCap: capOf(r.data.closuresCap),
    suspensionsCap: capOf(r.data.suspensionsCap),
    suspensionsCapped: r.data.suspensionsCapped === true,
  };
}

export async function reinstateGuest(id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await efInvoke<Record<string, unknown>>("admin-consumer-reinstate", { suspension_id: id });
  return r.ok ? { ok: true } : { ok: false, error: r.error };
}

export async function listLimits(): Promise<
  { ok: true; limits: AdminLimit[]; hits: LimitHit[]; hitsCap: number | null } | { ok: false; error: string }
> {
  const r = await efInvoke<{ limits?: AdminLimit[]; hits?: LimitHit[]; hitsCap?: unknown }>("admin-limits-list", {});
  if (!r.ok) return { ok: false, error: r.error };
  return { ok: true, limits: r.data.limits ?? [], hits: r.data.hits ?? [], hitsCap: capOf(r.data.hitsCap) };
}

// Not exported: a "use server" file exports async functions only.
const LIMIT_CONFLICT = "This limit changed since the page loaded. Reload to see its number, then save again.";

/** Saves one limit's number, its switch, or both, against the `updated_at`
 *  the page read. `conflict` is the stale-page answer: nothing was written. */
export async function setLimit(
  key: string,
  change: { max?: number; enabled?: boolean },
  updatedAt: string,
): Promise<{ ok: true; limit: SavedLimit } | { ok: false; conflict: boolean; error: string }> {
  const r = await efInvoke<{ limit?: SavedLimit }>("admin-limit-set", { key, ...change, updated_at: updatedAt });
  if (r.ok) {
    if (!r.data.limit) return { ok: false, conflict: false, error: "The server didn't answer the saved limit. Reload the page." };
    return { ok: true, limit: r.data.limit };
  }
  if (r.status === 409 || r.code === "config_conflict") return { ok: false, conflict: true, error: LIMIT_CONFLICT };
  return { ok: false, conflict: false, error: r.error };
}
