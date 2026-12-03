// business-web-list-place-customers' page (MESITA-5448): one page of a
// place's customers, and on the first unfiltered load the analytics of all.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { json } from "../core/http.ts";
import { readBoostPlace } from "../premier/boost.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { maskGuest } from "../wallet/money-admin.ts";
import { synthesizeCustomers } from "./customers-analytics.ts";

/** One page of customers; `before` already checked by the door. */
export async function listCustomers(
  admin: SupabaseClient,
  b: { place_id: string; customer?: unknown },
  before: { owed?: unknown; last_seen?: unknown; key?: unknown } | null,
): Promise<Response> {
  const placeRes = await readBoostPlace(admin, b.place_id);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);

  const livemode = paymentsLivemode();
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

  // Every customer, for the analytics: this page, then the rest by cursor.
  let analytics = null;
  if (!before && b.customer == null) {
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
    count: Number(s.count ?? 0),
    owed_cents: Number(s.owed_cents ?? 0),
    rows,
    next: s.next ?? null,
    ...(analytics ? { analytics } : {}),
  });
}

type CustomersAnswer = { count?: number; owed_cents?: number; rows?: Array<Record<string, unknown>>; next?: unknown };

function customerRow(r: Record<string, unknown>) {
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
