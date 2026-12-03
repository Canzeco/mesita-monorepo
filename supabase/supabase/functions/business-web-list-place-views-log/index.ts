// Supabase Edge Function — business-web-list-place-views-log
//
// MESITA-3213: Business › Views, the log of who viewed, liked and shared this
// place, newest first, a page at a time. Who is named is the SQL's call
// (place_views_log, Social's rule). The handle is never masked here: masking is a
// rule between guests (MESITA-2594), and the owner is not one. The member id
// stops at this function.
//
// MESITA-4538: each event carries the viewer's per-place customer key (never
// the member id), and `customer` filters the log to one guest.
//
// MESITA-4678 (Pato: "Anonymous users cannot be customers. however the log
// events for views can count for anonymous. Just mention Anonymous user"): a
// signed-out open is a row with no consumer. It reads "Anonymous user", with
// no face, handle or marks, and `customer: null`, so it is never a customer.
// Branch on the missing consumer, never on `anonymous`: that flag also marks
// a signed-in guest who hides their profile.
//
// Body: { place_id: uuid, before?: ISO timestamp, customer?: key }
// Response: { ok: true,
//             events: [{ kind: "viewed" | "saved" | "shared", at,
//                        customer, person: { name, avatarUrl, handle, followers, instagram } }],
//             next: ISO timestamp | null }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { isCustomerKey } from "../_shared/business/monitor.ts";
import { listPlaceViewsLog } from "../_shared/business/place-views-log.ts";

serveJson("business-web-list-place-views-log", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, before, customer } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  if (before !== undefined && (typeof before !== "string" || Number.isNaN(Date.parse(before)))) {
    return json({ ok: false, error: "before must be a timestamp" }, 400);
  }
  if (customer != null && !isCustomerKey(customer)) return json({ ok: false, error: "customer must be a customer key" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  return await listPlaceViewsLog(admin, user.id, { placeId, before, customer });
});
