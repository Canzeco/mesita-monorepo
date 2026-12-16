// Supabase Edge Function — consumer-place-report
//
// MESITA-7097: a signed-in guest says a place closed (the place screen's
// three dots). It switches nothing off: Admin › Reports and Credit Lines ›
// Closures list the place for staff to check.
//
// Body:     { place_id }
// Response: { ok: true } (a second report of the same place is the first)
// Errors:   bad_request 400 · not_found 404 · too_many_reports 429
// The test guest's report is not stored.

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { failWithRequestId, json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireConsumerRequest } from "../_shared/core/request.ts";
import { reportPlaceClosed } from "../_shared/places/closed-reports.ts";
import { isUuid } from "../_shared/places/place-id.ts";

serveJson("consumer-place-report", async (req) => {
  const ctx = await requireConsumerRequest(req);
  if (ctx instanceof Response) return ctx;
  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return json({ ok: false, code: "bad_request", error: "place_id is required" }, 400);
  if (ctx.testGuest) return json({ ok: true });
  const res = await reportPlaceClosed(ctx.admin, ctx.user.id, placeId);
  if (res.ok) return json({ ok: true });
  if (res.code === "not_found") return json({ ok: false, code: "not_found", error: "Place not found" }, 404);
  if (res.code === "too_many_reports") return json({ ok: false, code: "too_many_reports", error: "Too many reports. Try again later." }, 429);
  return failWithRequestId("consumer-place-report", "Couldn't send the report. Try again.", res.detail ?? res.code, { place_id: placeId });
});
