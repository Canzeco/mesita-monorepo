// Supabase Edge Function — business-credit-line-request
//
// MESITA-7407 (first MESITA-5409): Business › Payments "Request your balance
// limit". One click: the owner picks the new total and sending it accepts the
// terms shown. Mesita approves or rejects it in Admin › Revisions › Approvals;
// an approved limit goes live once the place's Stripe account takes payments
// (_shared/business/credit-line-go-live.ts). Idempotent on request_id.
//
// Owner (or Mesita staff) only. The Commerce account's terms must be accepted
// at the current version; Stripe may be connected before or after.
// US$1,000 · 10,000 · 100,000 only, above the limit live today, and
// US$100,000 only from US$10,000. One request at a time per place and mode.
//
// MESITA-7712: `kind` names the capacity asked for: "standard" (the balance
// limit; also what a body with no kind means) or "special" (Special
// capacity). Each kind is its own pipeline: its own waiting request, its own
// sizes (above that kind's live total) and its own terms (special-2026-12 for
// special). A request_id already stored under the other kind is kind_mismatch.
// A special request needs the flag special_vouchers: off, it answers 404
// not_available before anything is read or written. Standard never reads it.
//
// Body: { place_id, request_id: uuid, usd_cents (the new total),
//         terms_version (the version of the text the box showed),
//         kind?: "standard" | "special" }
//   A request_id this place already stored answers its stored row.
//   MESITA-5766: a new request takes one of the place's monthly request slots
//   (app_limits credit_requests_per_place_month) after every other guard; a
//   replay takes none.
// Response: { ok: true, replay, line: CreditLineView }
// Errors (code · HTTP): bad_request 400 · not_owner 403 · needs_contract 409 ·
//   amount_not_in_catalog 400 · limit_not_higher 409 (current_usd_cents) ·
//   size_locked 409 (needs_usd_cents) · currency_unsupported 409 ·
//   pending_exists 409 (line_id) · approved_waiting 409 (line_id) ·
//   terms_changed 409 (terms_version, the current one; retryable) ·
//   fx_unavailable 503 (retry_after_s) · fx_stale 503 ·
//   request_id_conflict 409 (line_id, usd_cents) · request_limit 429
//   (retry_at, when a slot frees) · kind_mismatch 409 (line_id, kind) ·
//   not_available 404 (kind special while the flag special_vouchers is off)
//
// Example request:
//   { "place_id": "5d1c1f0e-8a4b-4a0e-9d55-2f6f3b1a7c90", "request_id": "c1b0a7e2-6d3f-4a59-b1c8-2e7d9f0a4b63",
//     "usd_cents": 100000, "terms_version": "special-2026-12", "kind": "special" }
// Example response:
//   { "ok": true, "replay": false, "line": { "id": "7a2e9d3c-1b4f-4e6a-8c0d-9f5b2a1e3d47", "state": "pending",
//     "kind": "signed", "capacity_kind": "special", "usd_cents": 100000, "raises_from_usd_cents": 0,
//     "currency": "MXN", "local_cents": 1800000, "terms_version": "special-2026-12", ... } }

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { COMMERCE_ENDED, commerceEnded } from "../_shared/business/commerce-accounts.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { creditLineError } from "../_shared/business/credit-lines.ts";
import { parseCreditLineRequest } from "../_shared/business/credit-lines-parse.ts";
import { sendCreditLineRequest, specialRequestOff } from "../_shared/business/credit-line-send.ts";

serveJson("business-credit-line-request", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return creditLineError("bad_request", "place_id must be a Mesita place id");
  const parsed = parseCreditLineRequest(bodyRes.body);
  if ("code" in parsed) return creditLineError(parsed.code, parsed.error, parsed.extra);
  // MESITA-7712: Future Sales capacity is asked for only with the flag on.
  const off = await specialRequestOff(admin, parsed);
  if (off) return off;

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  if (await commerceEnded(admin, placeId)) return json(COMMERCE_ENDED, 409);
  return await sendCreditLineRequest(admin, { placeId, user, isOwner: canManage(access.role), headers: req.headers }, parsed);
});
