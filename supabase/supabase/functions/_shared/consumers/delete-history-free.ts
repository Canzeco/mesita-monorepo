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
import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";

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

type DeleteConsumerResult =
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
  ["premier_subscriptions", "payer_id"],
  ["place_creation_payments", "consumer_id"],
  ["wallet_entries", "consumer_id"],
  ["wallet_gifts", "sender_id"],
  ["wallet_gifts", "recipient_id"],
  ["wallet_loyalty_cards", "consumer_id"],
  ["wallet_payments", "consumer_id"],
  ["wallet_purchases", "consumer_id"],
  // MESITA-6542: a guest's bids; a won one is a purchase.
  ["wallet_bids", "consumer_id"],
  // MESITA-7129: the person Mesita pays. Money may still be owed or on its way
  // to their bank, so their record at Stripe stays too.
  ["payees", "consumer_id"],
  // MESITA-7132: a referrer. A commission earned and not paid yet is owed to
  // this person, and it is their row here that says who they are.
  ["partners", "consumer_id"],
  // MESITA-7124: what a restaurant whose Commerce account ended owes them.
  ["commerce_refunds", "consumer_id"],
] as const;

/**
 * Personal rows (MESITA-6169): a closed account has no use for them and they
 * name the person, so a soft close deletes them (a hard delete cascades them).
 * [table, column] for every foreign key to consumers or auth.users that is not
 * history. `consumer_stripe_customers` goes after its customer is deleted at
 * Stripe (detachStripeCustomers; one kept for a running Premier subscription
 * goes later, sweepClosedPayerCustomers), the rest in tombstoneDeletedConsumer.
 */
export const PERSONAL = [
  ["consumer_saved_addresses", "consumer_id"],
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
  ["place_closed_reports", "consumer_id"],
  // MESITA-7148: what the guest reported or wrote to Mesita.
  ["reports", "consumer_id"],
  ["business_search_attempts", "account_id"],
  // MESITA-6472: Mesita emails owed to a place's owner; none to a closed account.
  ["premier_owner_emails", "owner_id"],
  ["consumer_stripe_customers", "consumer_id"],
] as const;

const STRIPE_CUSTOMERS = "consumer_stripe_customers";

/** Rows that stay but lose the person: the name and phone on them are cleared. */
export const SCRUBBED = [["place_verification_requests", "consumer_id"]] as const;

/** Event rows that stay for the counts with no person on them: consumer_id is set to null. */
export const NULLED = [
  ["consumer_analytics_events", "consumer_id"],
  ["place_open_events", "consumer_id"],
  ["funnel_events", "user_id"],
] as const;

/** Foreign keys that stay as they are, and why. */
export const KEPT: Record<string, string> = {
  "consumers.id": "the row itself: tombstoned (deleted_at, the person cleared), never deleted",
  "consumer_suspensions.consumer_id": "a moderation record outlives the close",
  "social_reports.reported_id": "a report about the guest is evidence, not their data",
  "reports.reported_id": "a report about the guest is evidence, not their data",
  "reports.member_id": "the place's report, not the person's; the key goes null if the row is ever hard-deleted",
  "wallet_dispute_holds.consumer_id": "money; the key goes null if the row is ever hard-deleted",
  "place_members.consumer_id": "the role audit; a close is refused while a role is active",
  "place_invites.accepted_by": "the place's invite record; the key goes null on delete",
  "place_invites.invited_by": "the place's invite record; the key goes null on delete",
  "super_admins.user_id": "a super admin cannot close the account",
  "super_admins.added_by": "an admin's own record",
  "admin_operator_events.actor_user_id": "an operator's audit log",
  "app_config.updated_by": "an operator's audit log",
  "place_enrichment_runs.actor_user_id": "an operator's audit log",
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
 * Premier statuses whose subscription still bills the payer's Stripe customer,
 * or may yet (MESITA-6477): every status but the terminal `canceled` and
 * `refunded_duplicate`. Deleting a Stripe customer cancels its subscriptions at
 * once, so a close that deleted it would end the paid year the day the
 * account closes and the place would lose its tier with no refund.
 */
const CUSTOMER_HOLDING_STATUSES = [
  "pending_checkout",
  "pending_scheduled",
  "unknown",
  "active",
  "past_due",
  "scheduled",
] as const;

/** The payers among `payerIds` with a Premier subscription in this mode that
 *  still needs their customer. Throws when the read fails. */
async function premierHolders(admin: SupabaseClient, payerIds: string[], livemode: boolean): Promise<Set<string>> {
  if (payerIds.length === 0) return new Set();
  const { data, error } = await admin
    .from("premier_subscriptions")
    .select("payer_id")
    .in("payer_id", payerIds)
    .eq("livemode", livemode)
    .in("status", [...CUSTOMER_HOLDING_STATUSES]);
  if (error) throw new Error(`premier_subscriptions read: ${error.message}`);
  return new Set(((data ?? []) as Array<{ payer_id: string }>).map((r) => r.payer_id));
}

/** One customer deleted at Stripe, then its mapping row. False (logged) when
 *  Stripe refused; one already gone counts as deleted. */
async function deleteCustomer(
  admin: SupabaseClient,
  userId: string,
  customer: string,
  stripe: StripeCall,
): Promise<boolean> {
  try {
    await stripe("DELETE", `customers/${encodeURIComponent(customer)}`);
  } catch (err) {
    if (!(err instanceof StripeError && err.code === "resource_missing")) {
      console.error(`[delete-account] stripe customer ${customer} stays: ${String(err)}`);
      return false;
    }
  }
  const gone = await admin.from(STRIPE_CUSTOMERS).delete().eq("consumer_id", userId).eq("stripe_customer", customer);
  if (gone.error) console.error(`[delete-account] customer row ${customer} stays: ${gone.error.message}`);
  return !gone.error;
}

/**
 * The guest's Stripe customers, deleted at Stripe with the saved card on them
 * (MESITA-6169), then their mapping rows. Best effort and logged: a customer
 * that cannot be deleted (no key for its universe, Stripe down) keeps its
 * mapping row, so nothing is lost track of. One already gone counts as deleted.
 *
 * `keepPremier` (the soft close, MESITA-6477): a customer whose Premier
 * subscription still runs (CUSTOMER_HOLDING_STATUSES) stays, with its row,
 * until sweepClosedPayerCustomers finds the subscription over. A Premier read
 * that fails keeps the customer too. A hard close needs no check: a guest with
 * a premier_subscriptions row is history, never hard-closed.
 */
async function detachStripeCustomers(
  admin: SupabaseClient,
  userId: string,
  stripeFor: StripeFor,
  opts: { keepPremier: boolean },
): Promise<void> {
  const rows = await admin.from(STRIPE_CUSTOMERS).select("livemode, stripe_customer").eq("consumer_id", userId);
  if (rows.error) {
    console.error(`[delete-account] stripe customers of ${userId} stay: ${rows.error.message}`);
    return;
  }
  for (const c of (rows.data ?? []) as Array<{ livemode: boolean; stripe_customer: string }>) {
    const livemode = c.livemode === true;
    if (opts.keepPremier) {
      let holds: boolean;
      try {
        holds = (await premierHolders(admin, [userId], livemode)).has(userId);
      } catch (err) {
        console.error(`[delete-account] stripe customer ${c.stripe_customer} stays: ${String(err)}`);
        continue;
      }
      if (holds) {
        console.log(`[delete-account] stripe customer ${c.stripe_customer} stays until its Premier subscription ends`);
        continue;
      }
    }
    const stripe = stripeFor(livemode);
    if (!stripe) {
      console.error(`[delete-account] stripe customer ${c.stripe_customer} stays: no key for its universe`);
      continue;
    }
    await deleteCustomer(admin, userId, c.stripe_customer, stripe);
  }
}

/** How many closed guests' customers one sweep reads. */
const SWEEP_SCAN = 1000;

type CustomerSweep = { deleted: number; kept: number; failed: number };

/**
 * The rest of a close (MESITA-6477), run by cron-premier-sync: the Stripe
 * customers of closed guests that a close kept for a running Premier
 * subscription, or could not delete, in this mode. Each one whose guest has no
 * subscription in CUSTOMER_HOLDING_STATUSES left is deleted at Stripe, then
 * its mapping row; the rest wait for the next run. At most `limit` deletes.
 * Never throws: a read that fails deletes nothing and counts one failure.
 */
export async function sweepClosedPayerCustomers(
  admin: SupabaseClient,
  stripe: StripeCall,
  livemode: boolean,
  limit: number,
): Promise<CustomerSweep> {
  const counts: CustomerSweep = { deleted: 0, kept: 0, failed: 0 };
  const { data, error } = await admin
    .from(STRIPE_CUSTOMERS)
    .select("consumer_id, stripe_customer, consumers!inner(deleted_at)")
    .eq("livemode", livemode)
    .not("consumers.deleted_at", "is", null)
    .order("created_at", { ascending: true })
    .limit(SWEEP_SCAN);
  const rows = (data ?? []) as Array<{ consumer_id: string; stripe_customer: string }>;
  let holders: Set<string>;
  try {
    if (error) throw new Error(`closed customers read: ${error.message}`);
    holders = await premierHolders(admin, [...new Set(rows.map((r) => r.consumer_id))], livemode);
  } catch (err) {
    // Unread is not over: every customer waits for the next run.
    console.error("[delete-account] closed customers sweep", String(err));
    return { ...counts, failed: 1 };
  }
  for (const row of rows) {
    if (holders.has(row.consumer_id)) {
      counts.kept++;
      continue;
    }
    if (counts.deleted + counts.failed >= limit) break;
    if (await deleteCustomer(admin, row.consumer_id, row.stripe_customer, stripe)) counts.deleted++;
    else counts.failed++;
  }
  return counts;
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
 * deleted, their Stripe customer is deleted at Stripe (unless a Premier
 * subscription they pay still runs, MESITA-6477), every sign-in link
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

  if (stripeFor) await detachStripeCustomers(admin, userId, stripeFor, { keepPremier: true });
  for (const [table, column] of PERSONAL) {
    // Its rows went with their customers above, or stay with a customer kept
    // for a running Premier subscription (MESITA-6477).
    if (table === STRIPE_CUSTOMERS) continue;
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

  if (deps.stripeFor) await detachStripeCustomers(admin, userId, deps.stripeFor, { keepPremier: false });
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) return { ok: false, error: `auth_delete: ${error.message}` };
  await removeAvatars(admin, userId, avatarKey);
  return { ok: true, mode: "hard" };
}
