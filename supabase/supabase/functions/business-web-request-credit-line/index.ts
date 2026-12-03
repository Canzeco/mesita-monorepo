// Supabase Edge Function — business-web-request-credit-line
//
// MESITA-5409: Business › Offers "Request a credit line". Sending signs it:
// the ECB rate of the day, its date and source and the local amount are
// frozen on the row (place_credit_lines, status pending) together with
// Mesita's fee range today and the terms version and sha256. Mesita approves
// or rejects it in Admin › Manage › Credit lines. Idempotent on request_id.
//
// Owner (or Mesita staff) only; the place's Stripe account must charge in
// this server's mode; US$1,000 · 10,000 · 100,000 only; one pending request
// per place per mode.
//
// Body: { place_id, request_id: uuid, usd_cents, fx_date?: "YYYY-MM-DD" }
//   fx_date is the rate date the box previewed; a different server rate date
//   answers rate_changed with the new rate so the box refreshes.
// Response: { ok: true, replay, line: CreditLineView }
// Errors (code · HTTP): bad_request 400 · not_owner 403 · stripe_not_charging
//   409 · amount_not_in_catalog 400 · currency_unsupported 409 ·
//   pending_exists 409 (line_id) · fx_unavailable 503 (retry_after_s) ·
//   fx_stale 503 · rate_changed 409 (fx_rate, fx_date, local_cents) ·
//   request_id_conflict 409 (line_id, usd_cents)

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { json, readJson, serveJson } from "../_shared/core/http.ts";
import { requireBusinessRequest } from "../_shared/core/request.ts";
import { canManage, requirePlaceAccess } from "../_shared/business/place-access.ts";
import { isUuid } from "../_shared/places/place-id.ts";
import { readAccount, stripeStateOf } from "../_shared/business/payments.ts";
import { paymentsLivemode } from "../_shared/integrations/stripe/stripe.ts";
import { readVoucherPlace } from "../_shared/wallet/wallet.ts";
import { fxStore, usdRate } from "../_shared/business/fx.ts";
import {
  CREDIT_LINE_COLUMNS,
  type CreditLineRow,
  creditLineError,
  lineViews,
  parseCreditLineRequest,
  readCreditTerms,
  readFeeTerms,
} from "../_shared/business/credit-lines.ts";
import { requestCreditLine } from "../_shared/business/credit-line-request.ts";

serveJson("business-web-request-credit-line", async (req) => {
  const ctx = await requireBusinessRequest(req);
  if (ctx instanceof Response) return ctx;
  const { admin, user } = ctx;

  const bodyRes = await readJson<Record<string, unknown>>(req);
  if (!bodyRes.ok) return bodyRes.response;
  const placeId = bodyRes.body.place_id;
  if (!isUuid(placeId)) return creditLineError("bad_request", "place_id must be a Mesita place id");
  const parsed = parseCreditLineRequest(bodyRes.body);
  if ("code" in parsed) return creditLineError(parsed.code, parsed.error);

  const access = await requirePlaceAccess(admin, user, placeId);
  if (access instanceof Response) return access;

  const livemode = paymentsLivemode();
  const [account, placeRes, terms, fee] = await Promise.all([
    readAccount(admin, placeId),
    readVoucherPlace(admin, placeId),
    readCreditTerms(admin),
    readFeeTerms(admin),
  ]);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  const currency = String(placeRes.place?.currency ?? "MXN").toUpperCase();

  const one = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    const { data, error } = await q;
    if (error) throw new Error(`place_credit_lines: ${error.message}`);
    return (data ?? null) as CreditLineRow | null;
  };

  const outcome = await requestCreditLine({
    byRequestId: (requestId) => one(admin.from("place_credit_lines").select(CREDIT_LINE_COLUMNS)
      .eq("place_id", placeId).eq("request_id", requestId).maybeSingle()),
    isOwner: canManage(access.role),
    stripeCharging: stripeStateOf(account, livemode) === "charging",
    currency,
    pending: () => one(admin.from("place_credit_lines").select(CREDIT_LINE_COLUMNS)
      .eq("place_id", placeId).eq("livemode", livemode).eq("status", "pending").maybeSingle()),
    rate: (cur) => usdRate(fxStore(admin), cur),
    insert: async (row) => {
      const { data, error } = await admin.from("place_credit_lines").insert({ place_id: placeId, ...row })
        .select(CREDIT_LINE_COLUMNS).single();
      if (error?.code === "23505") return error.message.includes("one_pending") ? "pending_exists" : "replay";
      if (error) throw new Error(`place_credit_lines: ${error.message}`);
      return data as CreditLineRow;
    },
    terms: { version: terms.version, sha256: terms.sha256 },
    fee,
    signer: { id: user.id, email: user.email },
    livemode,
  }, parsed);

  if (!outcome.ok) return creditLineError(outcome.code, outcome.error, outcome.extra);
  if (!outcome.replay) {
    console.log("[business-web-request-credit-line]", JSON.stringify({
      place_id: placeId, line_id: outcome.line.id, usd_cents: outcome.line.usd_cents,
      local_cents: outcome.line.local_cents, fx_date: outcome.line.fx_date, livemode, by: user.id,
    }));
  }
  const [view] = lineViews([outcome.line], currency, 0);
  return json({ ok: true, replay: outcome.replay, line: view });
});
