// admin-bill-offer-stats-get · read the Pay Bill offer's rows (MESITA-5448)
// and fold them with bill-offer-stats.ts. Read-only.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { readAllCapped } from "./read-capped.ts";
import { json } from "../core/http.ts";
import { errorMessage } from "../core/errors.ts";
import { billOfferStats, DAY_MS, type LedgerEntry, type OfferEvent, type OfferPurchase, type PaidTab, WINDOW_DAYS } from "./bill-offer-stats.ts";

const PAID = ["paid", "refunded", "partly_refunded", "needs_review"];
/** Ids per side read: an `in` list rides in the URL (MESITA-6203: places
 *  too, not only guests). */
const IN_CHUNK = 100;

/** A paged read that also tells the door when it hit the ceiling. */
function reader() {
  let capped = false;
  return {
    get capped() {
      return capped;
    },
    // deno-lint-ignore no-explicit-any
    async all<T>(where: string, page: (from: number, to: number) => PromiseLike<{ data: any; error: { message: string } | null }>): Promise<T[]> {
      const r = await readAllCapped<T>("admin-bill-offer-stats-get", where, page);
      if (r.capped) capped = true;
      return r.rows;
    },
  };
}

async function readInputs(admin: SupabaseClient, nowMs: number, r: ReturnType<typeof reader>) {
  const since30 = new Date(nowMs - WINDOW_DAYS * DAY_MS).toISOString();
  const since60 = new Date(nowMs - 2 * WINDOW_DAYS * DAY_MS).toISOString();
  const [events, purchases] = await Promise.all([
    r.all<OfferEvent>("events", (a, b) =>
      admin.from("consumer_analytics_events").select("event, created_at, payload")
        .in("event", ["pay_bill_offer_shown", "pay_bill_offer_dismissed"]).gte("created_at", since30)
        .order("created_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
    r.all<OfferPurchase>("purchases", (a, b) =>
      admin.from("wallet_purchases").select("id, consumer_id, place_id, amount_cents, bonus_cents, paid_at")
        .eq("origin", "pay_bill").in("status", PAID).is("basket_lead_id", null).gte("paid_at", since60)
        .order("paid_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
  ]);
  const guests = [...new Set(purchases.map((p) => p.consumer_id).filter((c): c is string => !!c))];
  if (guests.length === 0) return { events, purchases, tabs: [] as PaidTab[], entries: [] as LedgerEntry[] };
  const places = [...new Set(purchases.map((p) => p.place_id))];
  const tabs: PaidTab[] = [];
  const entries: LedgerEntry[] = [];
  for (let i = 0; i < guests.length; i += IN_CHUNK) {
    const guestChunk = guests.slice(i, i + IN_CHUNK);
    for (let j = 0; j < places.length; j += IN_CHUNK) {
      const placeChunk = places.slice(j, j + IN_CHUNK);
      const [t, e] = await Promise.all([
        r.all<PaidTab>("tabs", (a, b) =>
          admin.from("pay_bills").select("id, consumer_id, place_id, bill_cents, credit_cents, paid_at")
            .eq("status", "paid").in("consumer_id", guestChunk).in("place_id", placeChunk).gte("paid_at", since60)
            .order("paid_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
        r.all<LedgerEntry>("entries", (a, b) =>
          admin.from("wallet_entries").select("consumer_id, place_id, kind, amount_cents, created_at")
            .in("consumer_id", guestChunk).in("place_id", placeChunk)
            .order("created_at", { ascending: true }).order("id", { ascending: true }).range(a, b)),
      ]);
      tabs.push(...t);
      entries.push(...e);
    }
  }
  return { events, purchases, tabs, entries };
}

/** The last 30 days' numbers, or a 500 when a read fails. */
export async function readBillOfferStats(admin: SupabaseClient): Promise<Response> {
  const nowMs = Date.now();
  try {
    const r = reader();
    const inputs = await readInputs(admin, nowMs, r);
    // capped: a read hit its ceiling, so the numbers are a floor.
    return json({ ok: true, stats: billOfferStats({ nowMs, ...inputs }), capped: r.capped });
  } catch (err) {
    console.error("[admin-bill-offer-stats-get]", errorMessage(err));
    return json({ ok: false, error: "Could not read the bill-offer numbers" }, 500);
  }
}
