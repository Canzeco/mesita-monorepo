// Supabase Edge Function — business-rewards-members-list
//
// MESITA-7703: the place's card members, newest activity first, 100 a page.
// A member is a first name and one initial; a guest who left is not listed.
//
// Body: { place_id: uuid, offset?: number }
// Response: { ok: true, members: [{ id, name, visits, visits_to_fill, cycle,
//             full, last_visit_day, joined_at }], next_offset: number | null }
//   404 not_available | not_found · 503 try_again

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { openGate } from "../_shared/rewards/gate.ts";
import { listMembers } from "../_shared/rewards/rewards.ts";

serveJson("business-rewards-members-list", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, offset } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  const gate = await openGate(admin, placeId);
  if (gate instanceof Response) return gate;
  if (offset != null && !(Number.isInteger(offset) && (offset as number) >= 0 && (offset as number) <= 100_000)) {
    return json({ ok: false, error: "offset must be a whole number" }, 400);
  }
  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  try {
    return json({ ok: true, ...(await listMembers(admin, placeId, Number(offset ?? 0))) });
  } catch (err) {
    return failWithRequestId("business-rewards-members-list", "Couldn't load the members. Try again.", err);
  }
});
