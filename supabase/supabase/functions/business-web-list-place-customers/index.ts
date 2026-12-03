// Supabase Edge Function — business-web-list-place-customers
//
// MESITA-4538: Business › Monitor › Customers (Pato: "it counts the people
// and how much you owe them"). Guests with any money row at the place in
// this universe, what the place owes each, when they were last seen; plus
// the count and the total owed. The owner and Mesita staff only.
//
// MESITA-4682 (Pato: "SOMEONE BECOMES YOUR CUSTOMER IF THEY HAVE CREDIT WITH
// YOU (EVEN IF GIFTED) … IF THEY HAVE SAVED YOUR PLACE BUT HAVEN'T VISITED
// YET"): savers count too, and each row adds saved, visits, spent (net of
// refunds) and vouchers, for the Customers table.
//
// MESITA-5368 (Pato: "do the same grid for Customers, Gifts and Payouts"): on
// the first, unfiltered load, `analytics` is synthesized from every
// place_customers row, paged to the end with its own cursor. Nothing stored.
//
// Body: { place_id, customer?: key, before?: { owed, last_seen, key } }
// Response: { ok, test_mode, timezone, count, owed_cents, rows, next, analytics? }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { readBoostPlace } from "../_shared/premier/boost.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { maskGuest } from "../_shared/wallet/money-admin.ts";
import { isCustomerKey } from "../_shared/business/monitor.ts";
import { synthesizeCustomers } from "./analytics.ts";

serveJson("business-web-list-place-customers", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const b = bodyRes.body;
  if (!isUuid(b.place_id)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (b.customer != null && !isCustomerKey(b.customer)) return json({ ok: false, error: "customer must be a customer key" }, 400);
  const before = (b.before ?? null) as { owed?: unknown; last_seen?: unknown; key?: unknown } | null;
  if (
    before &&
    (!Number.isInteger(Number(before.owed)) || typeof before.last_seen !== "string" || Number.isNaN(Date.parse(before.last_seen)) || !isCustomerKey(before.key))
  ) {
    return json({ ok: false, error: "before must be { owed, last_seen, key }" }, 400);
  }

  const access = await requirePlaceAccess(admin, user, b.place_id);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) {
    return json({ ok: false, code: "owner_only", error: "Only the place's owner sees these" }, 403);
  }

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
});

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
