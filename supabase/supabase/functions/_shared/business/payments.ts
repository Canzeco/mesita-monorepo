// Business › Payments (MESITA-3296): the place's Stripe Connect account and
// its money switches. Account layer only: the charges on the account are
// the voucher, bill and bid modules' (_shared/wallet, _shared/bills).
//
// The posture (Core § 8, gate 2026-08-29): a PLATFORM, not a marketplace. The
// place is the merchant of record, pays Stripe's fees and gets the Express
// dashboard; Stripe bears losses and collects the requirements; Mesita never
// holds the money. Stripe allows Express with the place paying and Stripe
// liable only from API version 2026-06-24.preview (its Dahlia changelog), so
// the account create carries that version, env-overridable. If Stripe still
// refuses the pair, the account is created with no dashboard instead: the
// money posture is the law, the dashboard is a convenience.
//
// Test mode until Pato flips PAYMENTS_STRIPE_MODE (paymentsStripeKey); agents never do.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { type StripeCall } from "../integrations/stripe/stripe.ts";
import { stripeStateOf } from "./payments-stripe-state.ts";

// The switches are payments-settings.ts, the agreement payments-terms.ts, the
// Stripe state payments-stripe-state.ts, the list-row money payments-list-row.ts
// and the account's creation payments-connect.ts (MESITA-7042). The account
// row's every write stays here (write-surface.test.ts).

// ── The account ────────────────────────────────────────────────────────────

export type AccountRow = {
  place_id: string;
  stripe_account_id: string;
  livemode: boolean;
  account_country: string | null;
  charges_enabled: boolean;
  details_submitted: boolean;
  payouts_enabled: boolean;
  requirements_due: string[];
  disabled_reason: string | null;
  /** MESITA-7108: the place's owner now is the one who connected or confirmed
   *  this account. False reads `charges_enabled` false too (the database's
   *  rule). Absent reads true. */
  owner_confirmed?: boolean;
};

export const ACCOUNT_COLUMNS =
  "place_id, stripe_account_id, livemode, account_country, charges_enabled, details_submitted, payouts_enabled, requirements_due, disabled_reason, owner_confirmed";

/** What Stripe's Account object says, as the row stores it. */
export function snapshotFromStripe(account: Record<string, unknown>, livemode: boolean): Omit<AccountRow, "place_id" | "stripe_account_id"> {
  const req = (account.requirements ?? {}) as { currently_due?: unknown; disabled_reason?: unknown };
  return {
    livemode,
    account_country: typeof account.country === "string" ? account.country : null,
    charges_enabled: account.charges_enabled === true,
    details_submitted: account.details_submitted === true,
    payouts_enabled: account.payouts_enabled === true,
    requirements_due: Array.isArray(req.currently_due) ? req.currently_due.filter((r): r is string => typeof r === "string") : [],
    disabled_reason: typeof req.disabled_reason === "string" ? req.disabled_reason : null,
  };
}

/** The one word the page shows for the account. */
type AccountState = "none" | "onboarding" | "ready" | "restricted" | "confirm";

/** `confirm` (MESITA-7108): the place has a new owner, who keeps this account
 *  or connects another before cards work again. */
export function accountState(row: Pick<AccountRow, "charges_enabled" | "details_submitted" | "disabled_reason" | "owner_confirmed"> | null): AccountState {
  if (!row) return "none";
  if (row.owner_confirmed === false) return "confirm";
  if (row.charges_enabled) return "ready";
  if (row.details_submitted || row.disabled_reason) return "restricted";
  return "onboarding";
}

/** Place Stripe, the seven values of docs/places/place-states.md (MESITA-3589), from the row
 *  alone: None · Onboarding · In review · Connected · Action needed ·
 *  Payouts paused · Restricted. Cards work in connected, action_needed and
 *  payouts_paused. */
export type StripeStage = "none" | "onboarding" | "in_review" | "connected" | "action_needed" | "payouts_paused" | "restricted" | "confirm";

export function stripeStage(
  row: Pick<AccountRow, "charges_enabled" | "details_submitted" | "disabled_reason" | "payouts_enabled" | "requirements_due" | "owner_confirmed"> | null,
): StripeStage {
  if (!row) return "none";
  if (row.owner_confirmed === false) return "confirm";
  if (!row.charges_enabled) {
    if (!row.details_submitted) return "onboarding";
    // Stripe is still checking what the owner sent: nothing to do but wait.
    const r = row.disabled_reason;
    if (!r || r === "requirements.pending_verification" || r === "under_review") return "in_review";
    return "restricted";
  }
  if (!row.payouts_enabled) return "payouts_paused";
  if ((row.requirements_due ?? []).length > 0) return "action_needed";
  return "connected";
}

/** What the page gets: never the account id, never Stripe's own words.
 *  An account from the other Stripe mode (a test account once payments run
 *  live) cannot take a payment, and onboarding replaces it: the page reads it
 *  as none, with `other_mode` so the owner is told why (MESITA-6246). */
export function accountView(stored: AccountRow | null, livemode: boolean) {
  const other_mode = stored !== null && stored.livemode !== livemode;
  const row = other_mode ? null : stored;
  return {
    other_mode,
    state: accountState(row),
    stage: stripeStage(row),
    livemode: row?.livemode ?? false,
    country: row?.account_country ?? null,
    charges_enabled: row?.charges_enabled ?? false,
    payouts_enabled: row?.payouts_enabled ?? false,
    details_submitted: row?.details_submitted ?? false,
    requirements_due: row?.requirements_due.length ?? 0,
  };
}
export type AccountView = ReturnType<typeof accountView>;

export async function readAccount(admin: SupabaseClient, placeId: string): Promise<AccountRow | null> {
  const { data, error } = await admin.from("place_payment_accounts").select(ACCOUNT_COLUMNS).eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_payment_accounts: ${error.message}`);
  return (data as AccountRow | null) ?? null;
}

/** Re-reads the account from Stripe and stores what it says. A row from the
 *  other universe (the key flipped) is left as it is and reported as it was. */
export async function refreshAccount(admin: SupabaseClient, stripe: StripeCall, row: AccountRow, livemode: boolean): Promise<AccountRow> {
  if (row.livemode !== livemode) return row;
  const account = await stripe("GET", `accounts/${row.stripe_account_id}`);
  const snapshot = snapshotFromStripe(account, livemode);
  const { error } = await admin.from("place_payment_accounts").update(snapshot)
    .eq("place_id", row.place_id).eq("stripe_account_id", row.stripe_account_id);
  if (error) throw new Error(`place_payment_accounts: ${error.message}`);
  // The database's rule on the same write (MESITA-7108): Stripe's word counts
  // once the current owner confirmed the account.
  return { ...row, ...snapshot, charges_enabled: snapshot.charges_enabled && row.owner_confirmed !== false };
}

/** Writes these columns on the account Stripe knows by this id (the Connect
 *  receiver's snapshot, pm-domains' wallet stamps). */
export async function updateAccountByStripeId(admin: SupabaseClient, accountId: string, patch: Record<string, unknown>) {
  return await admin.from("place_payment_accounts").update(patch).eq("stripe_account_id", accountId);
}

/** Stores a place's newly created Connect account and answers the row. */
export async function upsertAccount(admin: SupabaseClient, row: Record<string, unknown>) {
  return await admin.from("place_payment_accounts").upsert(row).select(ACCOUNT_COLUMNS).single();
}

/** How long a live (charging) snapshot is trusted without asking Stripe
 *  again (MESITA-5466). */
export const FRESH_SNAPSHOT_MS = 5 * 60_000;

/** A stored row worth answering without a Stripe GET: it charges in this
 *  server's mode and was written under five minutes ago. Any other state
 *  (onboarding, restricted, the other universe) is always re-read, so an owner
 *  back from onboarding sees Stripe's answer at once. `updated_at` is a proxy
 *  for the last sync: the onboarding upsert and pm-domains also move it, which
 *  can make a stale live row look fresh for at most five minutes; the
 *  Connect receiver's account.updated (connect-event-dispatch.ts) writes it
 *  too. Pure. */
export function isFreshSnapshot(
  row: { charges_enabled?: unknown; livemode?: unknown; updated_at?: unknown } | null | undefined,
  livemode: boolean,
  now: number = Date.now(),
): boolean {
  if (stripeStateOf(row, livemode) !== "charging") return false;
  const at = typeof row?.updated_at === "string" ? Date.parse(row.updated_at) : NaN;
  if (!Number.isFinite(at)) return false;
  const age = now - at;
  return age >= 0 && age < FRESH_SNAPSHOT_MS;
}

/** The account as Business › Payments and Credit show it (MESITA-5466): the
 *  stored row, re-read from Stripe unless it is a fresh live snapshot. A
 *  failed DB read rejects (the caller's 500); a failed Stripe call answers the
 *  stored row, as before. */
export async function accountForRead(
  admin: SupabaseClient,
  placeId: string,
  stripe: StripeCall | null,
  livemode: boolean,
  onRefreshError: (err: unknown) => void = () => {},
  now: number = Date.now(),
): Promise<AccountRow | null> {
  const { data, error } = await admin.from("place_payment_accounts").select(`${ACCOUNT_COLUMNS}, updated_at`).eq("place_id", placeId).maybeSingle();
  if (error) throw new Error(`place_payment_accounts: ${error.message}`);
  if (!data) return null;
  const { updated_at, ...row } = data as AccountRow & { updated_at?: unknown };
  if (!stripe || isFreshSnapshot({ ...row, updated_at }, livemode, now)) return row as AccountRow;
  try {
    return await refreshAccount(admin, stripe, row as AccountRow, livemode);
  } catch (err) {
    onRefreshError(err);
    return row as AccountRow;
  }
}
