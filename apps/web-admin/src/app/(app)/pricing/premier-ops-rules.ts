// Admin › Pricing › Premier subscriptions (MESITA-6465): what each row offers.
// The server refuses the same things; this only keeps a button off where the
// answer would be a refusal.

export type PremierOpsRow = {
  id: string;
  place_id: string;
  place_name: string | null;
  place_tier: number | null;
  payer_id: string | null;
  tier: 1 | 2;
  status: string;
  stripe_subscription_id: string | null;
  stripe_checkout_session_id: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  tier_override: 1 | 2 | null;
  tier_override_until: string | null;
  livemode: boolean;
  updated_at: string;
};

const RESERVATIONS = new Set(["pending_checkout", "pending_scheduled", "unknown"]);
const LIVE = new Set(["active", "past_due"]);

// MESITA-6818: tier 1 is Premier, the one plan (MESITA-6696); 2 is Max, retired, kept for old rows.
export const TIER_NAME: Record<number, string> = { 0: "Free", 1: "Premier", 2: "Max (retired)" };

/** Release is for a stuck reservation only. */
export function canRelease(row: PremierOpsRow): boolean {
  return RESERVATIONS.has(row.status);
}

/** An override only on a paid, live subscription. */
export function canOverride(row: PremierOpsRow): boolean {
  return LIVE.has(row.status);
}

/** The override as a row reads it, or null when none counts now. */
export function overrideText(row: PremierOpsRow, nowMs: number): string | null {
  if (!row.tier_override || !row.tier_override_until) return null;
  const until = Date.parse(row.tier_override_until);
  const name = TIER_NAME[row.tier_override];
  return until > nowMs ? `${name} until ${row.tier_override_until.slice(0, 10)}` : `${name}, ended ${row.tier_override_until.slice(0, 10)}`;
}

/** A yyyy-mm-dd from the date field, as the end of that day in UTC; null
 *  when it is not a date in the future. */
export function overrideUntil(day: string, nowMs: number): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(`${day}T23:59:59Z`);
  return Number.isFinite(ms) && ms > nowMs ? new Date(ms).toISOString() : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function isPlaceId(v: string): boolean {
  return UUID.test(v.trim());
}
