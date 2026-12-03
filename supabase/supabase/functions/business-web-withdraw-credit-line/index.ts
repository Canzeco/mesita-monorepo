// Supabase Edge Function — business-web-withdraw-credit-line
//
// MESITA-5409: Business › Offers "Withdraw" on a credit line request still
// waiting for Mesita: pending → withdrawn. A pending request is changed only
// by withdrawing it and sending a new one. Owner (or Mesita staff) only.
//
// Body: { place_id, line_id }
// Response: { ok: true }
// Errors: bad_request 400 · not_owner 403 · not_found 404 · not_pending 409 (status)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { creditLineError } from "../_shared/business/credit-lines.ts";

serveJson("business-web-withdraw-credit-line", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, line_id: lineId } = bodyRes.body;
  if (!isUuid(placeId) || !isUuid(lineId)) return creditLineError("bad_request", "place_id and line_id must be ids");

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return creditLineError("not_owner", "Only the owner can withdraw a credit line request");

  const { data, error } = await admin.from("place_credit_lines")
    .update({ status: "withdrawn", decided_at: new Date().toISOString(), decided_by: user.id })
    .eq("id", lineId).eq("place_id", placeId).eq("status", "pending")
    .select("id");
  if (error) return json({ ok: false, error: `place_credit_lines: ${error.message}` }, 500);
  if ((data ?? []).length === 0) {
    const { data: row } = await admin.from("place_credit_lines").select("status").eq("id", lineId).eq("place_id", placeId).maybeSingle();
    if (!row) return creditLineError("not_found", "No such credit line");
    return creditLineError("not_pending", "That request is no longer waiting", { status: (row as { status: string }).status });
  }
  console.log("[business-web-withdraw-credit-line]", JSON.stringify({ place_id: placeId, line_id: lineId, by: user.id }));
  return json({ ok: true });
});
