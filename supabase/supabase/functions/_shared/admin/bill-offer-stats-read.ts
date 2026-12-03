// admin-web-get-bill-offer-stats · read the Pay Bill offer's rows (MESITA-5448)
// and fold them with bill-offer-stats.ts. Read-only.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import { billOfferStats, DAY_MS, type LedgerEntry, type OfferEvent, type OfferPurchase, type PaidTab, WINDOW_DAYS } from "./bill-offer-stats.ts";

const PAGE = 1000;
/** A ceiling on any one read, so a runaway table never times the page out;
 *  hitting it is logged (the numbers are then a floor). */
const MAX_ROWS = 50_000;
const PAID = ["paid", "refunded", "partly_refunded", "needs_review"];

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
  console.error("[admin-web-get-bill-offer-stats] capped", JSON.stringify({ where, rows: out.length }));
  return out;
}

async function readInputs(admin: SupabaseClient, nowMs: number) {
  const since30 = new Date(nowMs - WINDOW_DAYS * DAY_MS).toISOString();
  const since60 = new Date(nowMs - 2 * WINDOW_DAYS * DAY_MS).toISOString();
  const [events, purchases] = await Promise.all([
    readAll<OfferEvent>("events", (a, b) =>
      admin.from("consumer_analytics_events").select("event, created_at, payload")
        .in("event", ["pay_bill_offer_shown", "pay_bill_offer_dismissed"]).gte("created_at", since30)
        .order("created_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
    readAll<OfferPurchase>("purchases", (a, b) =>
      admin.from("wallet_purchases").select("id, consumer_id, place_id, amount_cents, bonus_cents, paid_at")
        .eq("origin", "pay_bill").in("status", PAID).is("basket_lead_id", null).gte("paid_at", since60)
        .order("paid_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
  ]);
  const guests = [...new Set(purchases.map((p) => p.consumer_id).filter((c): c is string => !!c))];
  if (guests.length === 0) return { events, purchases, tabs: [] as PaidTab[], entries: [] as LedgerEntry[] };
  const places = [...new Set(purchases.map((p) => p.place_id))];
  const tabs: PaidTab[] = [];
  const entries: LedgerEntry[] = [];
  for (let i = 0; i < guests.length; i += 100) {
    const chunk = guests.slice(i, i + 100);
    const [t, e] = await Promise.all([
      readAll<PaidTab>("tabs", (a, b) =>
        admin.from("pay_tabs").select("id, consumer_id, place_id, bill_cents, credit_cents, paid_at")
          .eq("status", "paid").in("consumer_id", chunk).in("place_id", places).gte("paid_at", since60)
          .order("paid_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
      readAll<LedgerEntry>("entries", (a, b) =>
        admin.from("wallet_entries").select("consumer_id, place_id, kind, amount_cents, created_at")
          .in("consumer_id", chunk).in("place_id", places)
          .order("created_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
    ]);
    tabs.push(...t);
    entries.push(...e);
  }
  return { events, purchases, tabs, entries };
}

/** The last 30 days' numbers, or a 500 when a read fails. */
export async function readBillOfferStats(admin: SupabaseClient): Promise<Response> {
  const nowMs = Date.now();
  try {
    const inputs = await readInputs(admin, nowMs);
    return json({ ok: true, stats: billOfferStats({ nowMs, ...inputs }) });
  } catch (err) {
    console.error("[admin-web-get-bill-offer-stats]", errorMessage(err));
    return json({ ok: false, error: "Could not read the bill-offer numbers" }, 500);
  }
}
