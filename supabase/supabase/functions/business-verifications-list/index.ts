// Supabase Edge Function — business-verifications-list
//
// MESITA-3103. Super-admin only. Who runs a place and who asked to: with
// `place_id`, that place's owners and pending requests; without, every
// pending request (the Internal queue), oldest first, each with its place's
// name. Each guest carries their phone, Instagram handle and Member number so
// the review is a quick decision.
//
// Body: { place_id?: uuid }
// Response: { ok: true, owners: OwnerView[], pending: PendingVerification[], more?: boolean }
//   (_shared/business/pending-verification.ts; `more` on the queue only)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJsonOr, serveJson } from "../_shared/core/http.ts";
import { requireBusinessSuperAdmin } from "../_shared/core/request.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { listPlaceOwners } from "../_shared/business/place-access.ts";
import { listPendingVerifications, withPlaceNames } from "../_shared/business/place-verification.ts";

serveJson("business-verifications-list", async (req) => {
  const ctx = await requireBusinessSuperAdmin(req);
  if (ctx instanceof Response) return ctx;
  const { admin } = ctx;

  const body = await readJsonOr<{ place_id?: unknown }>(req, {});
  if (body.place_id != null && !isUuid(body.place_id)) {
    return json({ ok: false, error: "place_id must be a Mesita place id" }, 400);
  }
  if (isUuid(body.place_id)) {
    const listed = await listPlaceOwners(admin, body.place_id);
    if ("error" in listed) return json({ ok: false, error: listed.error }, 500);
    const named = await withPlaceNames(admin, listed.pending, "business-verifications-list");
    if ("error" in named) return json({ ok: false, error: named.error }, 500);
    return json({ ok: true, owners: listed.owners, pending: named.pending });
  }
  const result = await listPendingVerifications(admin, "business-verifications-list");
  if ("error" in result) return json({ ok: false, error: result.error }, 500);
  return json({ ok: true, owners: [], pending: result.pending, more: result.more });
});
