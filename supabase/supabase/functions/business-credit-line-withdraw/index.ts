// Supabase Edge Function — business-credit-line-withdraw
//
// MESITA-5409: Business › Offers "Withdraw" on a credit line request still
// waiting for Mesita: pending → withdrawn. A pending request is changed only
// by withdrawing it and sending a new one. Owner (or Mesita staff) only.
//
// MESITA-7712: `kind` names the capacity whose request is taken back:
// "standard" (also what a body with no kind means) or "special". A line of
// the other kind is kind_mismatch and stays as it is.
//
// Body: { place_id, line_id, kind?: "standard" | "special" }
// Response: { ok: true }
// Errors: bad_request 400 · not_owner 403 · not_found 404 · not_pending 409 (status) ·
//   kind_mismatch 409 (kind)
//
// Example request:
//   { "place_id": "5d1c1f0e-8a4b-4a0e-9d55-2f6f3b1a7c90", "line_id": "7a2e9d3c-1b4f-4e6a-8c0d-9f5b2a1e3d47", "kind": "special" }
// Example response:
//   { "ok": true }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { BAD_KIND_SENTENCE, capacityKindOf, creditLineError, KIND_MISMATCH, parseCapacityKind, withdrawCreditLine } from "../_shared/business/credit-lines.ts";

serveJson("business-credit-line-withdraw", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const { place_id: placeId, line_id: lineId } = bodyRes.body;
  if (!isUuid(placeId) || !isUuid(lineId)) return creditLineError("bad_request", "place_id and line_id must be ids");
  const kind = parseCapacityKind(bodyRes.body.kind);
  if (kind === null) return creditLineError("bad_request", BAD_KIND_SENTENCE);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;
  if (!canManage(access.role)) return creditLineError("not_owner", "Only the owner can withdraw a capacity request");

  const { data, error } = await withdrawCreditLine(admin, lineId, placeId, user.id, kind);
  if (error) return json({ ok: false, error: `place_credit_lines: ${error.message}` }, 500);
  if ((data ?? []).length === 0) {
    const { data: row, error: readError } = await admin.from("place_credit_lines").select("status, kind").eq("id", lineId).eq("place_id", placeId).maybeSingle();
    if (readError) return json({ ok: false, error: `place_credit_lines: ${readError.message}` }, 500);
    if (!row) return creditLineError("not_found", "No such capacity request");
    const rowKind = capacityKindOf(row as { kind?: string | null });
    if (rowKind !== kind) return creditLineError("kind_mismatch", KIND_MISMATCH, { kind: rowKind });
    return creditLineError("not_pending", "That request is no longer waiting", { status: (row as { status: string }).status });
  }
  console.log("[business-credit-line-withdraw]", JSON.stringify({ place_id: placeId, line_id: lineId, by: user.id }));
  return json({ ok: true });
});
