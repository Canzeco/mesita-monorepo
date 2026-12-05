// admin-voucher-sales-get · read voucher sales and disputes (MESITA-5448)
// and fold them by week with voucher-sales.ts. Read-only.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import { type DisputeInput, type SoldVoucher, voucherDisputes, voucherSalesByWeek, WINDOW_WEEKS } from "./voucher-sales.ts";
import { readPlaces } from "../places/place-read.ts";
import { chunked } from "../core/postgrest.ts";

const PAGE = 1000;
/** A ceiling on any one read, so a runaway table never times the page out;
 *  hitting it is logged (the numbers are then a floor). */
const MAX_ROWS = 50_000;
/** A purchase this far along has really sold the voucher, refunded,
 *  disputed or still under review alike — the same set bill-offer stats
 *  reads (admin-bill-offer-stats-get). */
const SOLD = ["paid", "refunded", "partly_refunded", "needs_review"];
const DAY_MS = 24 * 60 * 60 * 1000;
/** Ids per side read (MESITA-5652): an `in` list rides in the URL, and 500
 *  uuids is a request that can be refused for its length. */
export const SIDE_CHUNK = 100;

// deno-lint-ignore no-explicit-any
async function readAll<T>(where: string, page: (from: number, to: number) => PromiseLike<{ data: any; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) throw new Error(`${where}: ${error.message}`);
    const rows = Array.isArray(data) ? (data as T[]) : [];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
  console.error("[admin-voucher-sales-get] capped", JSON.stringify({ where, rows: out.length }));
  return out;
}

const SALES_COLUMNS = "id, place_id, voucher, amount_cents, bonus_cents, currency, paid_at";
/** `refunded_cents`: how much of the price went back, so a part refund is
 *  never shown as a whole one (MESITA-5643). */
const DISPUTE_COLUMNS = `${SALES_COLUMNS}, status, dispute_status, disputed_at, refunded_cents`;

function sideReadFailed(where: string, err: unknown): void {
  console.error("[admin-voucher-sales-get] side read failed", JSON.stringify({ where, error: errorMessage(err) }));
}

/** A side read (MESITA-5652): a failure is logged and the names read so far
 *  are returned; a place without one shows its id. */
async function readPlaceNames(admin: SupabaseClient, placeIds: readonly string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  try {
    for (const chunk of chunked([...new Set(placeIds)], SIDE_CHUNK)) {
      const { data, error } = await readPlaces(admin, "id, name").in("id", chunk);
      if (error) throw new Error(`places_read: ${error.message}`);
      for (const row of (data ?? []) as { id: string; name: string | null }[]) names.set(row.id, row.name ?? row.id);
    }
  } catch (err) {
    sideReadFailed("place_names", err);
  }
  return names;
}

/** When each purchase's bonus lands: its bonus entry's `available_at`, the
 *  same line the wallet read gives the catalog (wallet.ts ticketStatusesOf).
 *  A purchase with no bonus entry is not in the map. A side read
 *  (MESITA-5652): a failure is logged and the times read so far are returned,
 *  so a dispute row falls back to the status it has without the bonus time. */
async function readBonusTimes(admin: SupabaseClient, purchaseIds: readonly string[]): Promise<Map<string, string>> {
  const times = new Map<string, string>();
  try {
    for (const chunk of chunked([...new Set(purchaseIds)], SIDE_CHUNK)) {
      const rows = await readAll<{ purchase_id: string | null; available_at: string | null }>("bonus_times", (a, b) =>
        admin.from("wallet_entries").select("purchase_id, available_at").eq("kind", "bonus").gt("amount_cents", 0).in("purchase_id", chunk)
          .order("id", { ascending: true }).range(a, b));
      for (const row of rows) {
        if (row.purchase_id && row.available_at) times.set(row.purchase_id, row.available_at);
      }
    }
  } catch (err) {
    sideReadFailed("bonus_times", err);
  }
  return times;
}

/** The weeks and the dispute alert, or a 500 when a purchase read fails. The
 *  place names and the bonus times are side reads: they never fail it. */
export async function readVoucherSales(admin: SupabaseClient): Promise<Response> {
  const nowMs = Date.now();
  const since = new Date(nowMs - WINDOW_WEEKS * 7 * DAY_MS).toISOString();
  try {
    const [sold, disputed] = await Promise.all([
      readAll<SoldVoucher>("sold", (a, b) =>
        admin.from("wallet_purchases").select(SALES_COLUMNS).not("voucher", "is", null).in("status", SOLD).gte("paid_at", since)
          .order("paid_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
      readAll<DisputeInput>("disputed", (a, b) =>
        admin.from("wallet_purchases").select(DISPUTE_COLUMNS).not("voucher", "is", null).not("dispute_status", "is", null)
          .order("disputed_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
    ]);
    const [names, bonusTimes] = await Promise.all([
      readPlaceNames(admin, [...sold.map((p) => p.place_id), ...disputed.map((p) => p.place_id)]),
      readBonusTimes(admin, disputed.map((p) => p.id)),
    ]);
    const nameOf = (id: string) => names.get(id) ?? id;
    const weeks = voucherSalesByWeek(sold, nameOf, nowMs);
    const disputes = voucherDisputes(disputed, nameOf, nowMs, (id) => bonusTimes.get(id) ?? null);
    return json({ ok: true, window_weeks: WINDOW_WEEKS, weeks, disputes });
  } catch (err) {
    console.error("[admin-voucher-sales-get]", errorMessage(err));
    return json({ ok: false, error: "Could not read the voucher sales numbers" }, 500);
  }
}
