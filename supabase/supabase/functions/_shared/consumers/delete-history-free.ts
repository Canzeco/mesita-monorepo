// MESITA-1250 — the deletion law, encoded above the DB.
//
// Atlas §C: a place or consumer with transaction history is NEVER
// hard-deleted. Deletion is a state; references stay valid forever (that is
// what ON DELETE RESTRICT on the history tables means: reservations, bills,
// bill closures, loyalty cards, MESITA-6169). Hard-delete exists only here,
// for history-free aggregates, and in admin_reset_database which wipes
// history WITH the aggregates.
//
// This module is THE blessed delete door. consumer-account-delete is the
// HTTP caller; it does not delete tickets itself.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readAvatarKey, writeConsumer } from "./consumer-doc.ts";
import { followerRead } from "./consumer-instagram.ts";
import { json } from "../core/http.ts";
import { TOMBSTONE_EMAIL_DOMAIN } from "./tombstone-email.ts";
import type { EndPlanResult, StripeFor } from "./guest-plan.ts";
import { StripeError } from "../integrations/stripe/stripe.ts";

export function isDeletedConsumer(
  row: { deleted_at?: string | null } | null | undefined,
): boolean {
  return typeof row?.deleted_at === "string" && row.deleted_at.length > 0;
}

/** 410 for a closed consumer account. Same body on every guest surface. */
export function accountDeletedResponse(): Response {
  return json({
    ok: false,
    error: "This account is closed.",
    code: "account_deleted",
  }, 410);
}

export type DeleteConsumerResult =
  | { ok: true; mode: "soft" | "hard" }
  | { ok: false; error: string; status?: number; code?: string };

/**
 * What counts as history (MESITA-4921): bookings, and every money row. A hard
 * delete would cascade bills and loyalty cards away, cut credit and payments
 * from their owner. A new money table
 * that points at consumers belongs here.
 */
export const HISTORY = [
  ["reservations", "consumer_id"],
  ["pay_bills", "consumer_id"],
  ["consumer_bill_closures", "consumer_id"],
  ["premier_refill_purchases", "consumer_id"],
  ["place_creation_payments", "consumer_id"],
  ["wallet_entries", "consumer_id"],
  ["wallet_gifts", "sender_id"],
  ["wallet_gifts", "recipient_id"],
  ["wallet_loyalty_cards", "consumer_id"],
  ["wallet_payments", "consumer_id"],
  ["wallet_purchases", "consumer_id"],
] as const;

/**
 * Personal rows (MESITA-6169): a closed account has no use for them and they
 * name the person, so a soft close deletes them (a hard delete cascades them).
 * [table, column] for every foreign key to consumers or auth.users that is not
 * history. `consumer_stripe_customers` goes after its customer is deleted at
 * Stripe (detachStripeCustomers), the rest in tombstoneDeletedConsumer.
 */
export const PERSONAL = [
  ["saved_locations", "consumer_id"],
  ["consumer_calendar_feeds", "consumer_id"],
  ["consumer_notifications", "consumer_id"],
  ["consumer_push_tokens", "consumer_id"],
  ["consumer_instagram", "consumer_id"],
  ["consumer_instagram_claims", "consumer_id"],
  ["share_codes", "consumer_id"],
  ["share_signups", "consumer_id"],
  ["share_signups", "sharer_id"],
  ["pay_codes", "consumer_id"],
  ["place_activity", "consumer_id"],
  ["place_events", "consumer_id"],
  ["place_shares", "consumer_id"],
  ["place_requests", "consumer_id"],
  ["place_creation_attempts", "consumer_id"],
  ["place_verification_codes", "consumer_id"],
  ["place_verification_sends", "consumer_id"],
  ["social_blocks", "consumer_id"],
  ["social_blocks", "blocked_id"],
  ["social_reports", "consumer_id"],
  ["business_search_attempts", "account_id"],
  ["consumer_stripe_customers", "consumer_id"],
] as const;

const STRIPE_CUSTOMERS = "consumer_stripe_customers";

/** Rows that stay but lose the person: the name and phone on them are cleared. */
export const SCRUBBED = [["place_verification_requests", "consumer_id"]] as const;

/** Event rows that stay for the counts with no person on them: consumer_id is set to null. */
export const NULLED = [
  ["consumer_analytics_events", "consumer_id"],
  ["place_open_events", "consumer_id"],
] as const;

/** Foreign keys that stay as they are, and why. */
export const KEPT: Record<string, string> = {
  "consumers.id": "the row itself: tombstoned (deleted_at, the person cleared), never deleted",
  "consumer_suspensions.consumer_id": "a moderation record outlives the close",
  "social_reports.reported_id": "a report about the guest is evidence, not their data",
  "partners.consumer_id": "partner commission money; the key goes null if the row is ever hard-deleted",
  "wallet_dispute_holds.consumer_id": "money; the key goes null if the row is ever hard-deleted",
  "place_members.consumer_id": "the role audit; a close is refused while a role is active",
  "place_invites.accepted_by": "the place's invite record; the key goes null on delete",
  "place_invites.invited_by": "the place's invite record; the key goes null on delete",
  "super_admins.user_id": "a super admin cannot close the account",
  "super_admins.added_by": "an admin's own record",
  "admin_operator_events.actor_user_id": "an operator's audit log",
  "app_config.updated_by": "an operator's audit log",
  "place_enrichment_runs.actor_user_id": "an operator's audit log",
  // MESITA-6262: retired with guest feedback (MESITA-6254), empty, dropped by
  // MESITA-6261's migration; a hard delete still cascades them until then.
  "app_feedback.consumer_id": "retired and empty; MESITA-6261 drops the table",
  "place_reports.consumer_id": "retired and empty; MESITA-6261 drops the table",
};

export const AVATAR_BUCKET = "consumer-avatars";

/** Every stored photo of theirs. Best effort: the account is closed either way. */
async function removeAvatars(admin: SupabaseClient, userId: string, avatarKey: string | null): Promise<void> {
  const bucket = admin.storage.from(AVATAR_BUCKET);
  // The auth user id folder, and the random avatar_key folder (MESITA-6174).
  for (const folder of [userId, avatarKey]) {
    if (!folder) continue;
    const { data, error } = await bucket.list(folder, { limit: 1000 });
    const removed = error || !data?.length
      ? { error }
      : await bucket.remove(data.map((o) => `${folder}/${o.name}`));
    if (removed.error) console.error(`[delete-account] avatars of ${userId} stay: ${removed.error.message}`);
  }
}

export async function consumerHasTransactionHistory(
  admin: SupabaseClient,
  consumerId: string,
): Promise<{ ok: true; hasHistory: boolean } | { ok: false; error: string }> {
  // One failed read refuses the whole delete: an unread table is not an empty one.
  const reads = await Promise.all(HISTORY.map(async ([table, column]) => {
    const { error, count } = await admin
      .from(table)
      .select(column, { count: "exact", head: true })
      .eq(column, consumerId);
    return { table, error, count };
  }));
  const failed = reads.find((r) => r.error || r.count === null);
  if (failed) {
    return { ok: false, error: `${failed.table}_count: ${failed.error?.message ?? "no count"}` };
  }
  return { ok: true, hasHistory: reads.some((r) => (r.count ?? 0) > 0) };
}

/**
 * The guest's Stripe customers, deleted at Stripe with the saved card on them
 * (MESITA-6169), then their mapping rows. Best effort and logged: a customer
 * that cannot be deleted (no key for its universe, Stripe down) keeps its
 * mapping row, so nothing is lost track of. One already gone counts as deleted.
 */
async function detachStripeCustomers(admin: SupabaseClient, userId: string, stripeFor: StripeFor): Promise<void> {
  const rows = await admin.from(STRIPE_CUSTOMERS).select("livemode, stripe_customer").eq("consumer_id", userId);
  if (rows.error) {
    console.error(`[delete-account] stripe customers of ${userId} stay: ${rows.error.message}`);
    return;
  }
  for (const c of (rows.data ?? []) as Array<{ livemode: boolean; stripe_customer: string }>) {
    const stripe = stripeFor(c.livemode === true);
    if (!stripe) {
      console.error(`[delete-account] stripe customer ${c.stripe_customer} stays: no key for its universe`);
      continue;
    }
    try {
      await stripe("DELETE", `customers/${encodeURIComponent(c.stripe_customer)}`);
    } catch (err) {
      if (!(err instanceof StripeError && err.code === "resource_missing")) {
        console.error(`[delete-account] stripe customer ${c.stripe_customer} stays: ${String(err)}`);
        continue;
      }
    }
    const gone = await admin.from(STRIPE_CUSTOMERS).delete().eq("consumer_id", userId).eq("stripe_customer", c.stripe_customer);
    if (gone.error) console.error(`[delete-account] customer row ${c.stripe_customer} stays: ${gone.error.message}`);
  }
}

/** One call to Auth's admin API; false when it failed (logged). */
async function authUpdate(admin: SupabaseClient, userId: string, attrs: Record<string, unknown>): Promise<string | null> {
  const res = await admin.auth.admin.updateUserById(userId, attrs);
  if (res.error) console.error(`[delete-account] auth update of ${userId} failed: ${res.error.message}`);
  return res.error?.message ?? null;
}

/**
 * Hide the row, clear the person off it and free phone/email/sign-in so the
 * same person can sign up again (MESITA-6169): the guest's name and phone come
 * off reservations and verification requests, their personal rows are
 * deleted, their Stripe customer is deleted at Stripe, every sign-in link
 * (Google, Apple) is unlinked and the Auth profile data is cleared. A phone
 * that cannot be freed fails the close: the guest could not sign up again.
 */
export async function tombstoneDeletedConsumer(
  admin: SupabaseClient,
  userId: string,
  stripeFor?: StripeFor,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const now = new Date().toISOString();
  const row = await writeConsumer(admin, {
    mode: "update",
    id: userId,
    patch: {
      deleted_at: now,
      // MESITA-4921: nothing about the person stays on the row. full_name
      // follows first_name and last_name (consumers_full_name_sync).
      first_name: null,
      last_name: null,
      sex: null,
      birthday: null,
      birth_year: null,
      avatar_url: null,
      social_private: true,
      phone: null,
      instagram_handle: null,
      ...followerRead(null),
      instagram_verified_at: null,
      // MESITA-4659: the sharing choice goes with the handle.
      instagram_handle_shown: null,
    },
  });
  if (!row.ok) return { ok: false, error: `consumer_tombstone: ${row.error}` };

  // The name each accepted bill copied (pay_bills.guest_label).
  const labels = await admin.from("pay_bills").update({ guest_label: "Guest" }).eq("consumer_id", userId);
  if (labels.error) return { ok: false, error: `guest_label_clear: ${labels.error.message}` };
  // The name and phone each booking copied.
  const booked = await admin.from("reservations")
    .update({ guest_first_name: null, guest_last_name: null, consumer_phone: null })
    .eq("consumer_id", userId);
  if (booked.error) return { ok: false, error: `reservations_clear: ${booked.error.message}` };
  for (const [table, column] of SCRUBBED) {
    const { error } = await admin.from(table).update({ name: "Guest", contact: null }).eq(column, userId);
    if (error) return { ok: false, error: `${table}_clear: ${error.message}` };
  }
  for (const [table, column] of NULLED) {
    const { error } = await admin.from(table).update({ [column]: null }).eq(column, userId);
    if (error) return { ok: false, error: `${table}_clear: ${error.message}` };
  }

  if (stripeFor) await detachStripeCustomers(admin, userId, stripeFor);
  for (const [table, column] of PERSONAL) {
    if (table === STRIPE_CUSTOMERS) continue; // its rows went with their customers above
    const { error } = await admin.from(table).delete().eq(column, userId);
    if (error) return { ok: false, error: `${table}_clear: ${error.message}` };
  }

  // Google / Apple (and every other) sign-in link: without it the same
  // provider account would sign back in to this closed user.
  const links = await admin.rpc("consumer_auth_identities_delete", { p_user: userId });
  if (links.error) return { ok: false, error: `auth_identities: ${links.error.message}` };

  const tombstoneEmail = `deleted-${userId}${TOMBSTONE_EMAIL_DOMAIN}`;
  const rest = { email: tombstoneEmail, ban_duration: "876000h", user_metadata: {} };
  if (await authUpdate(admin, userId, { ...rest, phone: "" }) === null) return { ok: true };
  // The one call failed: free the phone alone, then the rest. Success without
  // the phone freed is not success.
  const phone = await authUpdate(admin, userId, { phone: "" });
  if (phone !== null) return { ok: false, error: `auth_phone_free: ${phone}` };
  const others = await authUpdate(admin, userId, rest);
  return others === null ? { ok: true } : { ok: false, error: `auth_tombstone: ${others}` };
}

/**
 * THE blessed consumer delete. Mesita One ends at Stripe first (MESITA-5976,
 * `endPlan` is guest-plan.ts's endGuestPlan): when it cannot be ended, nothing
 * is closed, so a closed guest is never billed. Then history → soft
 * (deleted_at + auth tombstone); history-free → delete the guest's Stripe
 * customers, then hard-delete auth.users (consumers cascades). Never deletes
 * reservations.
 */
export async function deleteConsumerAccount(
  admin: SupabaseClient,
  userId: string,
  deps: { endPlan: () => Promise<EndPlanResult>; stripeFor?: StripeFor },
): Promise<DeleteConsumerResult> {
  const history = await consumerHasTransactionHistory(admin, userId);
  if (!history.ok) return history;

  const plan = await deps.endPlan();
  if (!plan.ok) return { ok: false, error: plan.error, status: plan.status, code: plan.code };

  // Read before the hard delete cascades the consumers row away.
  const avatarKey = await readAvatarKey(admin, userId);

  if (history.hasHistory) {
    const tomb = await tombstoneDeletedConsumer(admin, userId, deps.stripeFor);
    if (!tomb.ok) return tomb;
    await removeAvatars(admin, userId, avatarKey);
    return { ok: true, mode: "soft" };
  }

  if (deps.stripeFor) await detachStripeCustomers(admin, userId, deps.stripeFor);
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) return { ok: false, error: `auth_delete: ${error.message}` };
  await removeAvatars(admin, userId, avatarKey);
  return { ok: true, mode: "hard" };
}
