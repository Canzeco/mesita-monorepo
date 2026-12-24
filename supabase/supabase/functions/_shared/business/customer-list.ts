// business-place-customers-list' page (MESITA-5448): one page of a
// place's customers, and on the first unfiltered load the analytics of all.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readBoostPlace } from "../premier/boost.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { maskGuest } from "../wallet/mask-guest.ts";
import { synthesizeCustomers } from "./customers-analytics.ts";
import { placeCurrency } from "./monitor.ts";
import { periodSince, type MonitorPeriod } from "./monitor-period.ts";

/** One page of customers; `before` already checked by the door. */
export async function listCustomers(
  admin: SupabaseClient,
  b: { place_id: string; customer?: unknown; no_analytics?: boolean; period?: MonitorPeriod },
  before: { owed?: unknown; last_seen?: unknown; key?: unknown } | null,
): Promise<Response> {
  const placeRes = await readBoostPlace(admin, b.place_id);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);

  const livemode = paymentsLivemode();
  // MESITA-5850: a customer's amounts are in the place's currency; the page
  // and every row say it, so no screen guesses one.
  const currency = placeCurrency(placeRes.place);
  const customerRow = (r: Record<string, unknown>) => ({ ...customerFigures(r), currency });
  const page = (cursor: unknown) =>
    admin.rpc("place_customers", {
      p_place_id: b.place_id,
      p_livemode: livemode,
      p_customer: b.customer ?? null,
      p_before: cursor,
    });
  const { data, error } = await page(before ? { owed: Number(before.owed), last_seen: before.last_seen, key: before.key } : null);
  if (error) {
    console.error(`[customers] place=${b.place_id} error=${error.message}`);
    return json({ ok: false, error: `place_customers: ${error.message}` }, 500);
  }

  const s = (data ?? {}) as CustomersAnswer;
  const rows = (s.rows ?? []).map(customerRow);

  // MESITA-6754 (decision, reversible): a period lists the guests seen in it
  // (last_seen inside the period); what the place owes each stays as of now.
  // The list is ordered by what is owed, not by time, so a period reads every
  // customer once (as the analytics already do) and answers one full page.
  const since = periodSince(b.period ?? "all", placeRes.place?.timezone, new Date());
  if (since && !before) {
    const all = [...rows];
    for (let next = s.next ?? null; next; ) {
      const more = await page(next);
      if (more.error) {
        console.error(`[customers] period place=${b.place_id} error=${more.error.message}`);
        return json({ ok: false, error: `place_customers: ${more.error.message}` }, 500);
      }
      const m = (more.data ?? {}) as CustomersAnswer;
      all.push(...(m.rows ?? []).map(customerRow));
      next = m.next ?? null;
    }
    const seen = all.filter((r) => typeof r.last_seen === "string" && Date.parse(r.last_seen) >= since.getTime());
    return json({
      ok: true,
      test_mode: !livemode,
      timezone: placeRes.place?.timezone ?? "America/Mexico_City",
      currency,
      count: seen.length,
      owed_cents: seen.reduce((sum, r) => sum + r.owed_cents, 0),
      rows: seen,
      next: null,
      ...(!b.no_analytics && b.customer == null ? { analytics: synthesizeCustomers(seen) } : {}),
    });
  }

  // Every customer, for the analytics: this page, then the rest by cursor.
  let analytics = null;
  // `no_analytics` (MESITA-6026): the CSV export pages on its own and would
  // throw these away, so the read of every customer is skipped.
  if (!b.no_analytics && !before && b.customer == null) {
    const all = [...rows];
    for (let next = s.next ?? null; next; ) {
      const more = await page(next);
      if (more.error) {
        console.error(`[customers] analytics place=${b.place_id} error=${more.error.message}`);
        return json({ ok: false, error: `place_customers: ${more.error.message}` }, 500);
      }
      const m = (more.data ?? {}) as CustomersAnswer;
      all.push(...(m.rows ?? []).map(customerRow));
      next = m.next ?? null;
    }
    analytics = synthesizeCustomers(all);
  }
  return json({
    ok: true,
    test_mode: !livemode,
    timezone: placeRes.place?.timezone ?? "America/Mexico_City",
    currency,
    count: Number(s.count ?? 0),
    owed_cents: Number(s.owed_cents ?? 0),
    rows,
    next: s.next ?? null,
    ...(analytics ? { analytics } : {}),
  });
}

type CustomersAnswer = { count?: number; owed_cents?: number; rows?: Array<Record<string, unknown>>; next?: unknown };

function customerFigures(r: Record<string, unknown>) {
  return {
    customer: r.customer,
    owed_cents: Number(r.owed_cents ?? 0),
    last_seen: r.last_seen,
    guest: maskGuest(r.guest_name as string | null, r.guest_email as string | null),
    face: r.face ?? null,
    saved: r.saved === true,
    visits: Number(r.visits ?? 0),
    spent_cents: Number(r.spent_cents ?? 0),
    vouchers: Number(r.vouchers ?? 0),
  };
}

/** What Activity › Customers counts of one guest at the place: `visits`, the
 *  bills they paid here, and `spent_cents`, their total net of refunds. */
export type CustomerVisits = { visits: number; spent_cents: number };

/** The Customers figures of a few guests, by consumer id (MESITA-7776: a live
 *  bid shows the place the bidder's history here). Each is read from
 *  place_customers itself, one guest at a time by their customer key, so no
 *  other page counts a visit or a refund its own way. A guest with no row at
 *  the place reads 0 and 0. A side read: a guest whose read failed is left out
 *  of the map, and nothing is thrown. Only the two figures leave this
 *  function: the row's name and email never do. */
export async function readCustomerVisits(
  admin: SupabaseClient,
  placeId: string,
  livemode: boolean,
  consumerIds: string[],
): Promise<Map<string, CustomerVisits>> {
  const out = new Map<string, CustomerVisits>();
  await Promise.all(consumerIds.map(async (consumerId) => {
    try {
      const key = await admin.rpc("place_customer_key", { p_place_id: placeId, p_consumer_id: consumerId });
      if (key.error || typeof key.data !== "string") throw new Error(key.error?.message ?? "no customer key");
      const { data, error } = await admin.rpc("place_customers", { p_place_id: placeId, p_livemode: livemode, p_customer: key.data, p_before: null });
      if (error) throw new Error(error.message);
      const row = ((data ?? {}) as CustomersAnswer).rows?.[0];
      const figures = row ? customerFigures(row) : null;
      out.set(consumerId, { visits: figures?.visits ?? 0, spent_cents: figures?.spent_cents ?? 0 });
    } catch (err) {
      console.error(`[customers] visits place=${placeId} error=${err instanceof Error ? err.message : err}`);
    }
  }));
  return out;
}
