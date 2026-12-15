// Supabase Edge Function — business-place-customers-list
//
// MESITA-4538: Business › Monitor › Customers (Pato: "it counts the people
// and how much you owe them"). Guests with any money row at the place in
// this universe, what the place owes each, when they were last seen; plus
// the count and the total owed. The owner, an editor and Mesita staff; a
// viewer gets 403 viewer_only (MESITA-6944).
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
// Body: { place_id, customer?: key, before?: { owed, last_seen, key },
//         no_analytics?: true (the CSV export: no analytics, MESITA-6026),
//         period?: 7d|30d|90d|all (MESITA-6861: week|month from older builds; MESITA-6754: guests seen in it; default all) }
// Response: { ok, test_mode, timezone, count, owed_cents, rows, next, analytics? }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canEdit, requirePlaceAccess, viewerRefused } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { isCustomerKey } from "../_shared/business/monitor.ts";
import { listCustomers } from "../_shared/business/customer-list.ts";
import { isMonitorPeriod } from "../_shared/business/monitor-period.ts";

serveJson("business-place-customers-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const b = bodyRes.body;
  if (!isUuid(b.place_id)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (b.period != null && !isMonitorPeriod(b.period)) return json({ ok: false, error: "period must be 7d, 30d, 90d or all" }, 400);
  if (b.customer != null && !isCustomerKey(b.customer)) return json({ ok: false, error: "customer must be a customer key" }, 400);
  const before = (b.before ?? null) as { owed?: unknown; last_seen?: unknown; key?: unknown } | null;
  if (
    before &&
    (!(typeof before.owed === "number" && Number.isInteger(before.owed)) || typeof before.last_seen !== "string" || Number.isNaN(Date.parse(before.last_seen)) || !isCustomerKey(before.key))
  ) {
    return json({ ok: false, error: "before must be { owed, last_seen, key }" }, 400);
  }

  const access = await requirePlaceAccess(admin, user, b.place_id);
  if (access instanceof Response) return access;
  if (!canEdit(access.role)) return viewerRefused("Viewers don't see customers");

  return await listCustomers(admin, { place_id: b.place_id, customer: b.customer, no_analytics: b.no_analytics === true, period: isMonitorPeriod(b.period) ? b.period : "all" }, before);
});
