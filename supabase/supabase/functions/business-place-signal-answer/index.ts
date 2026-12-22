// Supabase Edge Function — business-place-signal-answer
//
// MESITA-7658: the place was told guests reported it closed, or not taking
// their credit (a place_reported row in Me › Notifications, sent only while
// the flag place_signal_notice is on). Its owner or an editor answers "we are
// open". The answer is kept on the notice and shown to Mesita staff on Admin ›
// Approvals › Signals. It changes nothing else: no report is answered and no
// switch moves.
//
// Body:     { place_id: uuid }
// Response: { ok: true, answered } (how many notices were waiting)
//   400 bad_request · 403 viewer_only · 404 not_found · 500 with a request_id

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canEdit, placeAccess, viewerRefused } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";

const FN = "business-place-signal-answer";

serveJson("business-place-signal-answer", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const body = await readJson<Record<string, unknown>>(req);
  if (!body.ok) return body.response;
  const placeId = body.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_request", error: "place_id must be a uuid" }, 400);
  try {
    const access = await placeAccess(ctx.admin, ctx.user, placeId);
    if (!access) return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
    if (!canEdit(access.role)) return viewerRefused();
    const { data, error } = await ctx.admin.rpc("place_signal_answer", { p_place_id: placeId, p_by: ctx.user.id });
    if (error) throw new Error(`place_signal_answer: ${error.message}`);
    return json({ ok: true, answered: Number((data as { answered?: number } | null)?.answered ?? 0) });
  } catch (err) {
    return failWithRequestId(FN, "Nothing changed. Try again.", err, { place_id: placeId });
  }
});
