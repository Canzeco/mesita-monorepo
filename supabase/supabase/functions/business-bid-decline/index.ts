// Supabase Edge Function — business-bid-decline
//
// MESITA-7662: a place answers Not now to a guest's bid. Behind the `bids`
// flag: off, 404 not_available. The owner, an editor or Mesita staff
// (canEdit, the people who can accept); a viewer gets 403.
//
// Not now is final for that place on that bid: the bid leaves its list and
// a later Accept answers `passed`. The bid stays open for the other places;
// when none is left it ends at once (expired) and the guest is told. Nothing
// is charged. SQL wallet_bid_decline decides, under the bid's row lock.
//
// Body: { place_id: uuid, bid_id: uuid }
// Response: 200 { ok: true, status: "not_now" }
// Refusals: 400 invalid · 401 · 403 viewer_only | google_only ·
//   404 not_found | not_available · 409 taken | in_progress | expired |
//   cancelled | failed

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canEdit, requirePlaceAccess, viewerRefused } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { declineBid, VIEWER_REFUSED_LINE } from "../_shared/wallet/bid-accept.ts";

serveJson("business-bid-decline", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, bid_id: bidId } = bodyRes.body;
  if (!isUuid(placeId)) return json({ ok: false, code: "invalid", error: "place_id must be a Mesita place id" }, 400);
  if (!isUuid(bidId)) return json({ ok: false, code: "invalid", error: "bid_id must be a uuid" }, 400);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canEdit(access.role)) return viewerRefused(VIEWER_REFUSED_LINE);

  return await declineBid(admin, placeId, bidId, user.id);
});
