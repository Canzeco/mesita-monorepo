// Sending a credit line request (business-web-request-credit-line, MESITA-5409;
// wired here from its index.ts, MESITA-5448): the reads, requestCreditLine's
// deps over place_credit_lines, the log line and the reply.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { readAccount, stripeStateOf } from "./payments.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { fxStore, usdRate } from "./fx.ts";
import {
  CREDIT_LINE_COLUMNS,
  type CreditLineRequest,
  type CreditLineRow,
  creditLineError,
  insertCreditLine,
  lineViews,
  readCreditTerms,
  readFeeTerms,
} from "./credit-lines.ts";
import { requestCreditLine } from "./credit-line-request.ts";

/** Signs and stores one request; `isOwner` is canManage(access.role), decided by the door. */
export async function sendCreditLineRequest(
  admin: SupabaseClient,
  ctx: { placeId: string; user: AuthedUser; isOwner: boolean },
  parsed: CreditLineRequest,
): Promise<Response> {
  const { placeId, user, isOwner } = ctx;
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
    isOwner,
    stripeCharging: stripeStateOf(account, livemode) === "charging",
    currency,
    pending: () => one(admin.from("place_credit_lines").select(CREDIT_LINE_COLUMNS)
      .eq("place_id", placeId).eq("livemode", livemode).eq("status", "pending").maybeSingle()),
    rate: (cur) => usdRate(fxStore(admin), cur),
    insert: async (row) => {
      const { data, error } = await insertCreditLine(admin, placeId, row);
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
}
