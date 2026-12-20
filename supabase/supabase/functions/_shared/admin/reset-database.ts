// The reset's two halves — the DB wipe through admin_reset_database(), then a
// budgeted storage purge — served by admin-database-reset (moved out of
// its index.ts, MESITA-5448). The guards before it stay in the index.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { purgeStorageObjects } from "./storage-purge.ts";

// MESITA-5966: a storageOnly call purges every stored file, so it may run only
// as the continuation of a finished wipe. These are the tables the wipe
// empties that would still point at those files or hold money: the rows that
// own stored media (places, place_media_assets, consumers) and every table
// admin_reset_database() reads for its open-money and live-Stripe refusal
// (its open_rows CTE plus each public table with a livemode column).
// consumers owns the consumer-avatars files: an avatar uploaded after the wipe
// would otherwise be purged under its live row (MESITA-6229).
const FILE_OWNER_TABLES = [
  "places",
  "place_media_assets",
  "consumers",
] as const;

// admin_reset_database()'s open_rows CTE, filter for filter (livemode only).
const OPEN_MONEY: { table: string; statuses: string[] }[] = [
  { table: "wallet_payments", statuses: ["opening", "open", "needs_review"] },
  { table: "wallet_purchases", statuses: ["opening", "open", "needs_review"] },
  {
    table: "premier_refill_purchases",
    statuses: ["open", "paid", "refund_needed"],
  },
  { table: "pay_bills", statuses: ["accepted"] },
];

// Public tables with a livemode column (the SQL discovers these at run time;
// this list is the live schema's as of MESITA-5966). A renamed or dropped
// table makes the check fail closed, so a stale list refuses, never purges.
const LIVEMODE_TABLES = [
  // MESITA-7123: a terminated account carries the Stripe mode of its debt.
  "commerce_accounts",
  "consumer_stripe_customers",
  "partner_commissions",
  "pay_bills",
  "place_creation_payments",
  "place_credit_lines",
  "place_payment_accounts",
  "place_payment_accounts_other",
  "premier_refill_purchases",
  // MESITA-7478: a Business Premier subscription in Stripe's live mode.
  "premier_subscriptions",
  "wallet_dispute_holds",
  "wallet_entries",
  "wallet_gifts",
  "wallet_payments",
  "wallet_purchases",
  "wallet_reconcile_findings",
] as const;

/** Every table that must be empty before files may be purged on their own. */
const STORAGE_ONLY_EMPTY_TABLES: string[] = [
  ...new Set<string>([
    ...FILE_OWNER_TABLES,
    ...OPEN_MONEY.map((m) => m.table),
    ...LIVEMODE_TABLES,
  ]),
];

type StorageOnlyCheck =
  | { ok: true }
  | { ok: false; status: 409; result: Record<string, unknown> }
  | { ok: false; status: 500; error: string };

/**
 * Read-only. A storageOnly purge is allowed only when the wipe already
 * finished: no open live money, no live Stripe row, and no row left in a table
 * the wipe empties that owns files or money. Fails closed: a read error
 * refuses rather than purging blind.
 */
async function checkStorageOnlyAllowed(
  admin: SupabaseClient,
): Promise<StorageOnlyCheck> {
  const openMoney: { table: string; id: string; status: string }[] = [];
  let openMoneyCount = 0;
  for (const m of OPEN_MONEY) {
    const { data, count, error } = await admin
      .from(m.table)
      .select("id, status", { count: "exact" })
      .eq("livemode", true)
      .in("status", m.statuses)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) {
      return {
        ok: false,
        status: 500,
        error: `reset_check_failed: ${m.table}: ${error.message}`,
      };
    }
    openMoneyCount += count ?? 0;
    for (const r of (data ?? []) as { id: unknown; status: unknown }[]) {
      if (openMoney.length < 50) {
        openMoney.push({
          table: m.table,
          id: String(r.id),
          status: String(r.status),
        });
      }
    }
  }

  const livemodeRows: { table: string; id: string }[] = [];
  for (const table of LIVEMODE_TABLES) {
    const { data, error } = await admin.from(table).select("*").eq(
      "livemode",
      true,
    ).limit(5);
    if (error) {
      return {
        ok: false,
        status: 500,
        error: `reset_check_failed: ${table}: ${error.message}`,
      };
    }
    for (const j of (data ?? []) as Record<string, unknown>[]) {
      const id = j.stripe_account_id ?? j.stripe_customer ?? j.id ?? "?";
      livemodeRows.push({ table, id: String(id) });
    }
  }

  const rowsLeft: { table: string; count: number }[] = [];
  for (const table of STORAGE_ONLY_EMPTY_TABLES) {
    const { count, error } = await admin.from(table).select("*", {
      count: "exact",
      head: true,
    });
    if (error) {
      return {
        ok: false,
        status: 500,
        error: `reset_check_failed: ${table}: ${error.message}`,
      };
    }
    if ((count ?? 0) > 0) rowsLeft.push({ table, count: count ?? 0 });
  }

  if (
    openMoneyCount === 0 && livemodeRows.length === 0 && rowsLeft.length === 0
  ) return { ok: true };
  return {
    ok: false,
    status: 409,
    result: {
      ok: false,
      refused: [
        ...(openMoneyCount > 0 ? ["open_money"] : []),
        ...(livemodeRows.length > 0 ? ["livemode"] : []),
        ...(rowsLeft.length > 0 ? ["rows_left"] : []),
      ],
      open_money: openMoney,
      open_money_count: openMoneyCount,
      livemode_rows: livemodeRows,
      rows_left: rowsLeft,
    },
  };
}

type ResetActor = { id: string; email: string };

/** MESITA-6173: the trail of who ran a reset. Best effort, like the operator
 *  ledger: a failed insert is logged and never undoes or hides the wipe. */
async function recordResetHistory(
  admin: SupabaseClient,
  actor: ResetActor,
  storageOnly: boolean,
  result: Record<string, unknown>,
): Promise<void> {
  try {
    const { error } = await admin.from("admin_reset_history").insert({
      actor_user_id: actor.id,
      actor_email: actor.email,
      storage_only: storageOnly,
      result,
    });
    if (error) {
      console.error("[admin-database-reset] history insert:", error.message);
    }
  } catch (err) {
    console.error(
      "[admin-database-reset] history insert threw:",
      err instanceof Error ? err.message : err,
    );
  }
}

export async function resetDatabase(
  admin: SupabaseClient,
  input: { storageOnly: boolean; actor: ResetActor },
): Promise<Response> {
  const { actor, storageOnly } = input;
  console.log(
    `[admin-database-reset] actor=${actor.id} email=${actor.email} storageOnly=${storageOnly}`,
  );
  let result: Record<string, unknown> = {};
  const outcome = (o: string) =>
    console.log(
      `[admin-database-reset] actor=${actor.id} email=${actor.email} storageOnly=${storageOnly} outcome=${o}`,
    );
  if (storageOnly) {
    // --- A continuation: files only, and only after a finished wipe. ---
    // Never re-runs the wipe (that would delete anything the operator created
    // since), but never purges files that live rows still use either.
    const check = await checkStorageOnlyAllowed(admin);
    if (!check.ok) {
      outcome(check.status === 500 ? "check_failed" : "refused");
      if (check.status === 500) {
        return json({ ok: false, error: check.error }, 500);
      }
      return json({
        ok: false,
        code: "reset_refused",
        error:
          "Reset refused: files only runs after a finished wipe, and rows that use files or money are still there.",
        result: check.result,
      }, 409);
    }
  } else {
    // --- Delegate the DB wipe to the locked-down SQL function. ---
    const { data, error } = await admin.rpc("admin_reset_database");
    if (error) {
      outcome("failed");
      return json({ ok: false, error: `reset_failed: ${error.message}` }, 500);
    }
    result = (data ?? {}) as Record<string, unknown>;
    // MESITA-3590: the SQL function refuses (and changes nothing) while
    // money is open or a Stripe row is live. Nothing was wiped, so the
    // storage purge must not run either: the files still belong to rows.
    if (result.ok === false) {
      outcome("refused");
      return json({
        ok: false,
        code: "reset_refused",
        error: "Reset refused: money is open or a Stripe row is live.",
        result,
      }, 409);
    }
  }

  // --- Then collect the media the wipe orphaned, for one budget's worth. ---
  const purge = await purgeStorageObjects(admin);
  if (purge.error) {
    console.error("[admin-database-reset] storage_purge:", purge.error);
  }

  const final = {
    ...result,
    purged_storage_objects: purge.purged,
    remaining_storage_objects: purge.remaining,
    storage_done: purge.done,
    storage_purge_error: purge.error,
  };
  console.log(
    `[admin-database-reset] actor=${actor.id} email=${actor.email} storageOnly=${storageOnly} outcome=ok storage_done=${purge.done} purged=${purge.purged}`,
  );
  await recordResetHistory(admin, actor, storageOnly, {
    wiped: !storageOnly,
    purged_storage_objects: purge.purged,
    remaining_storage_objects: purge.remaining,
    storage_done: purge.done,
    storage_purge_error: purge.error,
  });
  return json({ ok: true, result: final });
}
