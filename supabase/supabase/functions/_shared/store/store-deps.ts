// MESITA-7583: the database and the stores behind store-purchase.ts.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { flagOn } from "../core/flags.ts";
import type { StoreDeps, StoreRow } from "./store-purchase.ts";
import { verifyStoreNotice, verifyStoreReceipt } from "./store-verify.ts";

const COLUMNS = "id, store, store_transaction_id, product, consumer_id, status";

function fail(what: string, message: string): never {
  throw new Error(`[store] ${what}: ${message}`);
}

export function storeDeps(admin: SupabaseClient): StoreDeps {
  const env = (name: string) => Deno.env.get(name);
  return {
    flagOn: () => flagOn(admin, "store_purchases"),
    verifyReceipt: (store, receipt) => verifyStoreReceipt(store, receipt, env),
    verifyNotice: (store, raw) => verifyStoreNotice(store, raw, env),
    async record(consumerId, p) {
      const inserted = await admin
        .from("store_transactions")
        .upsert({
          store: p.store,
          store_transaction_id: p.storeTransactionId,
          product: p.product,
          consumer_id: consumerId,
          purchase_row_id: null,
          sandbox: p.sandbox,
          purchased_at: p.purchasedAt,
        }, { onConflict: "store,store_transaction_id", ignoreDuplicates: true })
        .select(COLUMNS);
      if (inserted.error) fail("record", inserted.error.message);
      if (inserted.data?.length) return { row: inserted.data[0] as StoreRow, replayed: false };
      const standing = await admin
        .from("store_transactions")
        .select(COLUMNS)
        .eq("store", p.store)
        .eq("store_transaction_id", p.storeTransactionId)
        .single();
      if (standing.error) fail("record read", standing.error.message);
      return { row: standing.data as StoreRow, replayed: true };
    },
    async markGranted(row) {
      const now = new Date().toISOString();
      const { data, error } = await admin
        .from("store_transactions")
        .update({ status: "granted", granted_at: now, updated_at: now })
        .eq("id", row.id)
        .eq("status", "verified")
        .select(COLUMNS)
        .maybeSingle();
      if (error) fail("markGranted", error.message);
      return (data as StoreRow | null) ?? row;
    },
    async markRefunded(store, storeTransactionId) {
      const now = new Date().toISOString();
      const moved = await admin
        .from("store_transactions")
        .update({ status: "refunded", refunded_at: now, updated_at: now })
        .eq("store", store)
        .eq("store_transaction_id", storeTransactionId)
        .neq("status", "refunded")
        .select(COLUMNS)
        .maybeSingle();
      if (moved.error) fail("markRefunded", moved.error.message);
      if (moved.data) return { row: moved.data as StoreRow, changed: true };
      const standing = await admin
        .from("store_transactions")
        .select(COLUMNS)
        .eq("store", store)
        .eq("store_transaction_id", storeTransactionId)
        .maybeSingle();
      if (standing.error) fail("markRefunded read", standing.error.message);
      return { row: (standing.data as StoreRow | null) ?? null, changed: false };
    },
    // The add and the Premier year are wired with MESITA-7222's products: the
    // purchase row the app names as the store's account token, then the same
    // moves the Stripe payment runs (place-create-moves.ts, premier_add_days
    // with request_id `store:<row id>`). Until then nothing is granted.
    grant: () => Promise.resolve({ result: "not_built" }),
    revoke: (row) => {
      console.warn("[store] revoke_not_built", { row_id: row.id, product: row.product });
      return Promise.resolve();
    },
  };
}
