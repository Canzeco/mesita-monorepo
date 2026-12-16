// The first step of consumer-account-delete (MESITA-3777): one Google
// account signs into Consumer, Business and Admin, so closing the guest
// account would also wipe a place owner's Business access or a super-admin's
// Admin. Those accounts are refused here, before Stripe or the tombstone.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { moneyLabel } from "../_shared/core/money-label.ts";

type Read = { ok: true; value: boolean } | { ok: false; error: string };

/** Live place_members rows for this consumer (revoked_at is null). */
export async function managesPlace(admin: SupabaseClient, userId: string): Promise<Read> {
  const { count, error } = await admin
    .from("place_members")
    .select("id", { count: "exact", head: true })
    .eq("consumer_id", userId)
    .is("revoked_at", null);
  return error ? { ok: false, error: error.message } : { ok: true, value: (count ?? 0) > 0 };
}

/** A super_admins row by this user id, else (a row whose user_id is not
 *  backfilled yet) by this email; the email lookup runs only when user_id
 *  matched nothing. */
export async function isSuperAdmin(admin: SupabaseClient, userId: string, emailLower: string | null | undefined): Promise<Read> {
  const byId = await admin.from("super_admins").select("email", { count: "exact", head: true }).eq("user_id", userId);
  if (byId.error) return { ok: false, error: byId.error.message };
  if ((byId.count ?? 0) > 0 || !emailLower) return { ok: true, value: (byId.count ?? 0) > 0 };
  const byEmail = await admin.from("super_admins").select("email", { count: "exact", head: true }).eq("email", emailLower);
  return byEmail.error ? { ok: false, error: byEmail.error.message } : { ok: true, value: (byEmail.count ?? 0) > 0 };
}

export type CloseGuardDeps = {
  /** Live place_members rows for this consumer (revoked_at is null). */
  managesPlace: () => Promise<{ ok: true; value: boolean } | { ok: false; error: string }>;
  /** A super_admins row by this email or this user id. */
  isSuperAdmin: () => Promise<{ ok: true; value: boolean } | { ok: false; error: string }>;
};

type CloseGuard =
  | { ok: true }
  | { ok: false; status: number; body: Record<string, unknown> };

const RUNS_A_PLACE_MESSAGE =
  "This account also runs a place on Mesita Business. Close the place there first.";
const ADMIN_MESSAGE = "This account is a Mesita admin and can't be closed here.";

/** A failed read: the raw text stays in the server log, the guest gets a fixed line and an id. */
function readFailed(what: string, error: string): CloseGuard {
  const requestId = crypto.randomUUID();
  console.error("[consumer-account-delete]", JSON.stringify({ request_id: requestId, what, error }));
  return {
    ok: false,
    status: 500,
    body: { ok: false, error: "Couldn't close your account. Try again.", request_id: requestId },
  };
}

export async function closeGuard(deps: CloseGuardDeps): Promise<CloseGuard> {
  const admin = await deps.isSuperAdmin();
  if (!admin.ok) return readFailed("super_admin_read", admin.error);
  if (admin.value) return { ok: false, status: 409, body: { ok: false, code: "is_admin", error: ADMIN_MESSAGE } };
  const place = await deps.managesPlace();
  if (!place.ok) return readFailed("place_members_read", place.error);
  if (place.value) return { ok: false, status: 409, body: { ok: false, code: "runs_a_place", error: RUNS_A_PLACE_MESSAGE } };
  return { ok: true };
}

/** MESITA-7124: what a guest with unpaid locked credit is told before their
 *  account closes. `refunds` names each amount, `refund_ids` their tickets; the app shows the sentence in
 *  the guest's language and sends confirm_unpaid_refund: true to go on. Pure. */
export function unpaidRefundWarning(locked: { amount_cents: number; currency: string; refund_ids: string[] }[]): Record<string, unknown> {
  const totals = new Map<string, number>();
  for (const l of locked) totals.set(l.currency, (totals.get(l.currency) ?? 0) + l.amount_cents);
  const refunds = [...totals].map(([currency, amount_cents]) => ({ currency: currency.toUpperCase(), amount_cents }));
  const amounts = refunds.map((r) => moneyLabel(r.amount_cents, r.currency)).join(" + ");
  return {
    ok: false,
    code: "unpaid_refund",
    error: `Mesita still has to pay you ${amounts} of locked credit. If you close your account, you can't add the bank account it is paid to.`,
    refunds,
    refund_ids: locked.flatMap((l) => l.refund_ids),
  };
}
