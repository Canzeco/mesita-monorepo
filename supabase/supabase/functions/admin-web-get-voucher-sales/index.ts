// Supabase Edge Function — admin-web-get-voucher-sales
//
// MESITA-5138: Admin › Offers' voucher sales, by week — the count and
// money of Welcome, Small, Medium and Big voucher sales, per place and in
// total — plus the dispute/chargeback alert: every voucher purchase a
// Stripe dispute has ever touched (Big first — MX$10,000 at +50% bonus),
// flagged on wallet_purchases by connect-events.ts's charge.dispute.created
// / charge.dispute.closed handler (MESITA-3460's door, MESITA-5138's write).
// Read-only; the rates it measures are cashback_defaults, Admin › Offers'
// own editable row.
// super_admins only.
//
// Body: none (POST {}).
// Response: { ok: true, window_weeks, weeks: VoucherSalesWeek[],
//   disputes: DisputedVoucher[] }
// Refusals: 401 · 403 (not a super_admin) · 500 { error }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json, serveJson } from "../_shared/core/http.ts";
import { requireAdminRequest } from "../_shared/core/request.ts";
import { errorMessage } from "../_shared/core/errors.ts";
import { type DisputeInput, type SoldVoucher, voucherDisputes, voucherSalesByWeek, WINDOW_WEEKS } from "./sales.ts";

const PAGE = 1000;
/** A ceiling on any one read, so a runaway table never times the page out;
 *  hitting it is logged (the numbers are then a floor). */
const MAX_ROWS = 50_000;
/** A purchase this far along has really sold the voucher, refunded,
 *  disputed or still under review alike — the same set bill-offer stats
 *  reads (admin-web-get-bill-offer-stats). */
const SOLD = ["paid", "refunded", "partly_refunded", "needs_review"];
const DAY_MS = 24 * 60 * 60 * 1000;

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
  console.error("[admin-web-get-voucher-sales] capped", JSON.stringify({ where, rows: out.length }));
  return out;
}

const SALES_COLUMNS = "id, place_id, voucher, amount_cents, bonus_cents, currency, paid_at";
const DISPUTE_COLUMNS = `${SALES_COLUMNS}, status, dispute_status, disputed_at`;

async function readPlaceNames(admin: SupabaseClient, placeIds: readonly string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const ids = [...new Set(placeIds)];
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const { data, error } = await admin.from("profiles").select("id, name").in("id", chunk);
    if (error) throw new Error(`places_read: ${error.message}`);
    for (const row of (data ?? []) as { id: string; name: string | null }[]) names.set(row.id, row.name ?? row.id);
  }
  return names;
}

serveJson("admin-web-get-voucher-sales", async (req) => {
  const ctx = await requireAdminRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;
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
    const names = await readPlaceNames(admin, [...sold.map((p) => p.place_id), ...disputed.map((p) => p.place_id)]);
    const nameOf = (id: string) => names.get(id) ?? id;
    const weeks = voucherSalesByWeek(sold, nameOf, nowMs);
    const disputes = voucherDisputes(disputed, nameOf);
    return json({ ok: true, window_weeks: WINDOW_WEEKS, weeks, disputes });
  } catch (err) {
    console.error("[admin-web-get-voucher-sales]", errorMessage(err));
    return json({ ok: false, error: "Could not read the voucher sales numbers" }, 500);
  }
});
