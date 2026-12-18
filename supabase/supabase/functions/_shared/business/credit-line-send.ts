// Sending a credit line request (business-credit-line-request, MESITA-5409;
// wired here from its index.ts, MESITA-5448): the reads, requestCreditLine's
// deps over place_credit_lines, the log line and the reply.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { type OnboardingRead, readOnboardingState } from "./onboarding-state.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { fxStore, usdRate } from "./fx.ts";
import { CREDIT_LINE_COLUMNS, type CreditLineRow, creditLineError, insertCreditLine } from "./credit-lines.ts";
import type { CreditLineRequest } from "./credit-lines-parse.ts";
import { lineViews } from "./credit-lines-views.ts";
import { readCreditTerms, readFeeTerms, type SizeHistoryLine } from "./credit-lines-catalog.ts";
import { requestCreditLine } from "./credit-line-request.ts";
import { limitGiveBack, limitSubjectId, limitTake } from "../core/limits.ts";
import { OPEN_ACCOUNT, OPEN_ACCOUNT_STATUS } from "./commerce-accounts.ts";

/** Stores one request (MESITA-6751: no signature); `isOwner` is canManage(access.role), decided by the door. */
export async function sendCreditLineRequest(
  admin: SupabaseClient,
  ctx: { placeId: string; user: AuthedUser; isOwner: boolean },
  parsed: CreditLineRequest,
  /** The env reader and the Stripe caller; parameters only so a test can answer them. */
  deps: Pick<OnboardingRead, "env" | "stripe"> = {},
): Promise<Response> {
  const { placeId, user, isOwner } = ctx;
  const livemode = paymentsLivemode(deps.env);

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
    readCreditTerms(admin),
    readFeeTerms(admin),
  ]);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  // MESITA-5577: Stripe and the Commerce agreement come from the one onboarding
  // state, in the payments livemode, never from this door's own queries.
  // MESITA-5633: Stripe is asked before a "no" (onboarding-state.ts, Fresh),
  // and the approved-line step, which this door does not use, is not read.
  // A replay reads neither: requestCreditLine answers it before both guards.
  const onboarding = stored
    ? { stripe_ready: false, credit_account_signed: false }
    : await readOnboardingState(admin, placeId, { ...deps, steps: ["stripe_ready", "credit_account_signed"], fresh: true });
  // A step that could not be read is unknown, not "no": a 500, as the failed
  // account read always was, never a false "Connect Stripe first".
  if (onboarding.stripe_ready === null || onboarding.credit_account_signed === null) {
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
    stripeCharging: onboarding.stripe_ready,
    contractSigned: onboarding.credit_account_signed,
    currency,
    // MESITA-6751: a request waiting for Mesita, or an approved line waiting
    // for the owner (approved, not accepted, not ended); the pending one first.
    pending: async () => {
      const { data, error } = await admin.from("place_credit_lines").select(`${CREDIT_LINE_COLUMNS}, ${OPEN_ACCOUNT}`)
        .eq("place_id", placeId).eq(OPEN_ACCOUNT_STATUS, "open").eq("livemode", livemode)
        .or("status.eq.pending,and(status.eq.approved,accepted_at.is.null,ended_at.is.null)")
        .order("signed_at", { ascending: false }).limit(5);
      if (error) throw new Error(`place_credit_lines: ${error.message}`);
      const rows = (data ?? []) as CreditLineRow[];
      return rows.find((r) => r.status === "pending") ?? rows[0] ?? null;
    },
    // MESITA-5686: what opens the next size, read in this livemode. A new
    // Commerce account starts again at the first size (MESITA-7123).
    approvedLines: async () => {
      const { data, error } = await admin.from("place_credit_lines").select(`usd_cents, status, fx_source, accepted_at, ${OPEN_ACCOUNT}`)
        .eq("place_id", placeId).eq(OPEN_ACCOUNT_STATUS, "open").eq("livemode", livemode).eq("status", "approved");
      if (error) throw new Error(`place_credit_lines: ${error.message}`);
      return (data ?? []) as SizeHistoryLine[];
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
        console.error("[business-credit-line-request]", JSON.stringify({ outcome: "limit_give_back_failed", place_id: placeId, error: e instanceof Error ? e.message : String(e) }));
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
    livemode,
  }, parsed);

  if (!outcome.ok) return creditLineError(outcome.code, outcome.error, outcome.extra);
  if (!outcome.replay) {
    console.log("[business-credit-line-request]", JSON.stringify({
      place_id: placeId, line_id: outcome.line.id, usd_cents: outcome.line.usd_cents,
      local_cents: outcome.line.local_cents, fx_date: outcome.line.fx_date, livemode, by: user.id,
    }));
  }
  const [view] = lineViews([outcome.line], currency, new Map());
  return json({ ok: true, replay: outcome.replay, line: view });
}
