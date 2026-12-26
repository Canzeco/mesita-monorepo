// Sending a balance limit request (business-credit-line-request, MESITA-5409;
// wired here from its index.ts, MESITA-5448): the reads, requestCreditLine's
// deps over place_credit_lines, the log line and the reply.
//
// MESITA-7712: every read below is of the request's own kind (standard when
// the body names none): the request that waits, the rows the size starts
// from and the terms. The month's request slots are one count for both.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { errorMessage } from "../core/errors.ts";
import { json } from "../core/http.ts";
import { type OnboardingRead, readOnboardingState } from "./onboarding-state.ts";
import { signerIp } from "./loyalty-cards-contract.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { fxStore, usdRate } from "./fx.ts";
import { capacityKindOf, CREDIT_LINE_COLUMNS, type CreditLineRow, creditLineError, insertCreditLine, termsVersionOf } from "./credit-lines.ts";
import type { CreditLineRequest } from "./credit-lines-parse.ts";
import { lineViews } from "./credit-lines-views.ts";
import { type LimitLine, readCreditTerms, readFeeTerms } from "./credit-lines-catalog.ts";
import { requestCreditLine } from "./credit-line-request.ts";
import { limitGiveBack, limitSubjectId, limitTake } from "../core/limits.ts";
import { OPEN_ACCOUNT, OPEN_ACCOUNT_STATUS } from "./commerce-accounts.ts";
import { flagOn } from "../core/flags.ts";

/** The answer to a Mesita Capital request while the flag is off. */
export const SPECIAL_OFF = { ok: false, code: "not_available", error: "Not available yet" } as const;

/** MESITA-7712: a place asks for Mesita Capital only once the flag
 *  special_vouchers is on. Off (or unread), the request answers 404
 *  not_available and nothing is read or written for it. A standard request
 *  never reads the flag. Staff doors do not come through here. */
export async function specialRequestOff(admin: SupabaseClient, parsed: CreditLineRequest): Promise<Response | null> {
  if (capacityKindOf(parsed) !== "special") return null;
  return (await flagOn(admin, "special_vouchers")) ? null : json(SPECIAL_OFF, 404);
}

/** Stores one request; `isOwner` is canManage(access.role), decided by the door. */
export async function sendCreditLineRequest(
  admin: SupabaseClient,
  ctx: { placeId: string; user: AuthedUser; isOwner: boolean; headers: Headers },
  parsed: CreditLineRequest,
  /** The env reader; a parameter only so a test can answer it. */
  deps: Pick<OnboardingRead, "env"> = {},
): Promise<Response> {
  const { placeId, user, isOwner, headers } = ctx;
  const livemode = paymentsLivemode(deps.env);
  const kind = capacityKindOf(parsed);

  const one = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>) => {
    const { data, error } = await q;
    if (error) throw new Error(`place_credit_lines: ${error.message}`);
    return (data ?? null) as CreditLineRow | null;
  };
  const byRequestId = (requestId: string) => one(admin.from("place_credit_lines").select(CREDIT_LINE_COLUMNS)
    .eq("place_id", placeId).eq("request_id", requestId).maybeSingle());

  // MESITA-5633: the replay comes first, as in requestCreditLine's own order.
  // A request_id this place already stored answers its stored line (or
  // request_id_conflict) with no onboarding read, so the retry of a request
  // that went through never answers a 500 for a step it does not need.
  const [stored, placeRes, terms, fee] = await Promise.all([
    byRequestId(parsed.request_id),
    readVoucherPlace(admin, placeId),
    readCreditTerms(admin, termsVersionOf(kind)),
    readFeeTerms(admin),
  ]);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  // MESITA-7407: only the terms come first; Stripe may be connected after. A
  // replay reads nothing: requestCreditLine answers it before the guard.
  const onboarding = stored
    ? { credit_account_signed: false }
    : await readOnboardingState(admin, placeId, { ...deps, steps: ["credit_account_signed"] });
  // Unknown is not "no": a 500, never a false "Sign the Commerce agreement first".
  if (onboarding.credit_account_signed === null) {
    return json({ ok: false, error: "Couldn't read the place's onboarding state" }, 500);
  }
  const currency = String(placeRes.place?.currency ?? "MXN").toUpperCase();

  // requestCreditLine's first lookup is the one made above; a later one (a
  // lost insert race) reads again.
  let lookedUp = false;
  const outcome = await requestCreditLine({
    byRequestId: (requestId) => {
      if (lookedUp) return byRequestId(requestId);
      lookedUp = true;
      return Promise.resolve(stored);
    },
    isOwner,
    contractSigned: onboarding.credit_account_signed,
    currency,
    // A request waiting for Mesita, or an approved limit waiting for Stripe
    // (approved, not live, not ended); the pending one first.
    pending: async () => {
      const { data, error } = await admin.from("place_credit_lines").select(`${CREDIT_LINE_COLUMNS}, ${OPEN_ACCOUNT}`)
        .eq("place_id", placeId).eq(OPEN_ACCOUNT_STATUS, "open").eq("livemode", livemode).eq("kind", kind)
        .or("status.eq.pending,and(status.eq.approved,accepted_at.is.null,ended_at.is.null)")
        .order("signed_at", { ascending: false }).limit(5);
      if (error) throw new Error(`place_credit_lines: ${error.message}`);
      const rows = (data ?? []) as CreditLineRow[];
      return rows.find((r) => r.status === "pending") ?? rows[0] ?? null;
    },
    // The limit live today, in this livemode. A new Commerce account starts
    // again from zero (MESITA-7123).
    approvedLines: async () => {
      const { data, error } = await admin.from("place_credit_lines").select(`usd_cents, local_cents, status, fx_source, accepted_at, ended_at, ${OPEN_ACCOUNT}`)
        .eq("place_id", placeId).eq(OPEN_ACCOUNT_STATUS, "open").eq("livemode", livemode).eq("kind", kind).eq("status", "approved");
      if (error) throw new Error(`place_credit_lines: ${error.message}`);
      return (data ?? []) as LimitLine[];
    },
    rate: (cur) => usdRate(fxStore(admin), cur),
    // MESITA-5766: one slot of the place's monthly requests, both modes alike.
    takeSlot: () => limitTake(admin, "credit_requests_per_place_month", limitSubjectId(placeId)),
    // MESITA-5895: the insert stored nothing, so the slot goes back.
    giveBackSlot: async () => {
      try {
        const back = await limitGiveBack(admin, "credit_requests_per_place_month", limitSubjectId(placeId));
        if (!back.ok) console.error("[business-credit-line-request]", JSON.stringify({ outcome: "limit_give_back_failed", place_id: placeId, error: back.error }));
      } catch (e) {
        console.error("[business-credit-line-request]", JSON.stringify({ outcome: "limit_give_back_failed", place_id: placeId, error: errorMessage(e) }));
      }
    },
    insert: async (row) => {
      const { data, error } = await insertCreditLine(admin, placeId, row);
      if (error?.code === "23505") return error.message.includes("one_pending") ? "pending_exists" : "replay";
      if (error) throw new Error(`place_credit_lines: ${error.message}`);
      return data as CreditLineRow;
    },
    terms: { version: terms.version, sha256: terms.sha256 },
    fee,
    signer: { id: user.id, email: user.email },
    from: { ip: signerIp(headers)?.slice(0, 100) ?? null, user_agent: (headers.get("user-agent") ?? "").slice(0, 400) || null },
    livemode,
  }, parsed);

  if (!outcome.ok) return creditLineError(outcome.code, outcome.error, outcome.extra);
  if (!outcome.replay) {
    console.log("[business-credit-line-request]", JSON.stringify({
      place_id: placeId, line_id: outcome.line.id, usd_cents: outcome.line.usd_cents,
      raises_from_usd_cents: outcome.line.raises_from_usd_cents, livemode, by: user.id,
      ...(kind === "special" ? { kind } : {}),
    }));
  }
  const [view] = lineViews([outcome.line], currency, new Map());
  return json({ ok: true, replay: outcome.replay, line: view });
}
