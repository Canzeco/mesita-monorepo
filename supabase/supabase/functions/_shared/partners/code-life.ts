// The life of a referral code (MESITA-7969, moved out of admin.ts unchanged):
// its status, the renewal at the edge, and the date a partner's leaving ends
// it. Every reader of a code asks these rules: the check and the create door
// (code.ts), the partner's console (reads.ts) and Admin's list (admin.ts).
// Pure functions plus the one read of the SQL rule partner_code_renews;
// nothing here writes. PartnerPurchaseKind sits here too, so the money
// paths (commission.ts, commission-rules.ts, premier/platform-charge-events.ts)
// load no Admin console code.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";

export type PartnerCodeStatus = "active" | "expired" | "deactivated";

/** What a commission was earned on (partner_commissions.purchase_kind). */
export type PartnerPurchaseKind = "place_create" | "premier";

/** A code's status at `now`: deactivated wins over expired. Pure. */
export function partnerCodeStatus(row: { expires_at: string; deactivated_at: string | null }, now: number): PartnerCodeStatus {
  if (row.deactivated_at) return "deactivated";
  const expires = Date.parse(row.expires_at);
  return Number.isFinite(expires) && expires > now ? "active" : "expired";
}

// ── Renewal at the edge (MESITA-5784, MESITA-5934) ─────────────────────────
//
// A code that earned in its 12 months renews for 12 more: the daily pg_cron
// job partner-codes-roll (00:15 UTC) moves its expires_at. Between its date
// and that run the row still holds the old date, so every reader asks the
// same SQL rule the roll uses (partner_code_renews) for a code past its date
// by less than the grace, and a code that renews reads as it will after the
// roll: active, expiring PARTNER_CODE_MONTHS after its old date. So the
// checkout takes it, the partner console and Admin show it live, and its
// partner cannot create a second code in that window (has_active_code) and
// lose the renewal.

/** How long a code works. A new code expires this many UTC calendar months
 *  after its creation; a renewal moves expires_at this many more. */
export const PARTNER_CODE_MONTHS = 12;

/** How long past expires_at a code that will renew still reads live: 25
 *  hours, the longest wait for the next 00:15 UTC run (24h) plus an hour for
 *  a late run. */
export const PARTNER_CODE_RENEWAL_GRACE_MS = 25 * 60 * 60 * 1000;

/** Is this code past its date by less than the grace, and not turned off?
 *  Only such a code is worth asking partner_code_renews about. Pure. */
export function inRenewalGrace(row: { expires_at: string; deactivated_at: string | null }, now: number): boolean {
  if (row.deactivated_at) return false;
  const expires = Date.parse(row.expires_at);
  return Number.isFinite(expires) && expires <= now && now - expires < PARTNER_CODE_RENEWAL_GRACE_MS;
}

/** The shared SQL rule: does this code renew at the next roll? Throws on a
 *  failed read, so a failure is never read as live. */
export async function partnerCodeRenews(admin: SupabaseClient, code: string): Promise<boolean> {
  const { data, error } = await admin.rpc("partner_code_renews", { p_code: code });
  if (error) throw new Error(`partner_code_renews: ${error.message}`);
  return data === true;
}

/** The codes among `rows` that are in their grace and renew. Asks the rule
 *  once per such code (a partner has at most one). Throws on a failed read. */
export async function readRenewingCodes(
  admin: SupabaseClient,
  rows: ReadonlyArray<{ code: string; expires_at: string; deactivated_at: string | null }>,
  now: number,
): Promise<Set<string>> {
  const asked = rows.filter((r) => inRenewalGrace(r, now)).map((r) => r.code);
  const answers = await Promise.all(asked.map(async (code) => [code, await partnerCodeRenews(admin, code)] as const));
  return new Set(answers.filter(([, renews]) => renews).map(([code]) => code));
}

/** The date the roll writes: PARTNER_CODE_MONTHS UTC calendar months after
 *  `expiresAt`, clamped to the month's last day like Postgres (29 February
 *  plus 12 months is 28 February). Pure. */
export function renewedExpiry(expiresAt: string): string {
  const d = new Date(expiresAt);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + PARTNER_CODE_MONTHS);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}

/** A code as it reads once renewed: when `renewing` holds it, expires_at is
 *  the date the roll will write. Pure. */
export function asRenewed<T extends { code: string; expires_at: string }>(row: T, renewing: ReadonlySet<string>): T {
  return renewing.has(row.code) ? { ...row, expires_at: renewedExpiry(row.expires_at) } : row;
}

/** A code as the check sees it: when its partner left the program, the code
 *  ended then (or at its own deactivation, whichever came first). Pure. */
export function partnerCodeOf<T extends { deactivated_at: string | null }>(row: T, partnerLeftAt: string | null): T {
  if (!partnerLeftAt) return row;
  if (row.deactivated_at && row.deactivated_at <= partnerLeftAt) return row;
  return { ...row, deactivated_at: partnerLeftAt };
}
