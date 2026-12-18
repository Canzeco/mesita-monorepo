// The owner accepts an approved credit line (business-credit-line-accept,
// MESITA-6751; Pato in MESITA-6702).
//
// The Commerce agreement is the one signature. A request carries none; once
// Mesita approves it, the owner accepts the amount with one recorded click,
// and only then are the rate, the local amount and the terms fixed and the
// line live. The line is stated in US dollars and fixed in the place's
// currency at the ECB rate of the day the owner accepts it.
//
// Whether that click is legally enough is the lawyer's question (MESITA-6703);
// Pato's call is to build the click now.
//
// The order is fixed: owner, the line (this place's, this mode), a replay (a
// line already accepted answers itself, before anything else is read), the
// line's state (only an approved line waiting for the owner), the currency,
// Stripe, the Commerce agreement, the terms version the owner was shown, and the
// rate last: the box names the rate date it showed, and a different day's
// rate is rate_changed with the new amount so the owner reads it before the
// click. Pure over its deps, so every guard is tested without a database
// (credit-line-accept.test.ts). The write is place_credit_line_accept, under
// the row lock, which re-checks the state, the currency and Stripe, and refuses
// needs_guarantor when the Commerce agreement asks for one who has not signed
// (MESITA-7125).

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { AuthedUser } from "../core/auth.ts";
import { json } from "../core/http.ts";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { type FxError, type FxRate, fxStore, localCents, rate4, usdRate } from "./fx.ts";
import { type OnboardingRead, readOnboardingState } from "./onboarding-state.ts";
import { signerIp } from "./loyalty-cards-contract.ts";
import {
  type AcceptWrite,
  acceptCreditLineRow,
  type AcceptWriteResult,
  COMMERCE_ACCOUNT_TERMINATED,
  CREDIT_LINE_COLUMNS,
  CREDIT_TERMS_VERSION,
  type CreditLineErrorCode,
  creditLineError,
  type CreditLineRow,
  NEEDS_GUARANTOR,
} from "./credit-lines.ts";
import type { CreditLineAccept } from "./credit-lines-parse.ts";
import { lineState, lineViews } from "./credit-lines-views.ts";

export type AcceptDeps = {
  /** owner or Mesita staff (canManage) */
  isOwner: boolean;
  /** The line under this place and livemode, or null. */
  line(): Promise<CreditLineRow | null>;
  /** The onboarding state's stripe_ready, fresh. */
  stripeCharging(): Promise<boolean | null>;
  /** The onboarding state's credit_account_signed. */
  contractSigned(): Promise<boolean | null>;
  /** places.currency, upper case. */
  currency: string;
  /** The current credit line terms version. */
  termsVersion: string;
  rate(currency: string): Promise<FxRate | FxError>;
  write(w: Omit<AcceptWrite, "line_id" | "place_id" | "livemode" | "by" | "by_email" | "ip" | "user_agent">): Promise<AcceptWriteResult>;
};

type AcceptOutcome =
  | { ok: true; replay: boolean; line: CreditLineRow }
  | { ok: false; code: CreditLineErrorCode; error: string; extra?: Record<string, unknown> };

const fail = (code: CreditLineErrorCode, error: string, extra?: Record<string, unknown>): AcceptOutcome =>
  ({ ok: false, code, error, ...(extra ? { extra } : {}) });

const NOT_APPROVED = "This credit line is not waiting for you to accept it";

export async function acceptCreditLine(deps: AcceptDeps, req: CreditLineAccept): Promise<AcceptOutcome> {
  if (!deps.isOwner) return fail("not_owner", "Only the owner can accept a credit line");
  const line = await deps.line();
  if (!line) return fail("not_found", "No such credit line");
  if (line.accepted_at) return { ok: true, replay: true, line };
  const state = lineState(line);
  if (state !== "to_accept") return fail("not_approved", NOT_APPROVED, { status: state });
  if (line.usd_cents === null || (line.fx_source !== "ecb" && line.fx_source !== "identity")) {
    return fail("not_approved", NOT_APPROVED, { status: state });
  }
  if (line.currency.toLowerCase() !== deps.currency.toLowerCase()) {
    return fail("currency_mismatch", "Your place's currency is no longer this line's");
  }
  const charging = await deps.stripeCharging();
  if (charging === null) throw new Error("Couldn't read the place's Stripe account");
  if (!charging) return fail("stripe_not_charging", "Connect Stripe first");
  const signed = await deps.contractSigned();
  if (signed === null) throw new Error("Couldn't read the place's Commerce agreement");
  if (!signed) return fail("needs_contract", "Sign the Commerce agreement first");
  if (req.terms_version !== deps.termsVersion) {
    return fail("terms_changed", "The credit line terms changed. Reload the page to read them and accept again", {
      terms_version: deps.termsVersion,
    });
  }

  const fx = await deps.rate(deps.currency);
  if (!fx.ok) return fail(fx.code, fx.error, fx.retry_after_s ? { retry_after_s: fx.retry_after_s } : undefined);
  if (fx.source !== line.fx_source) return fail("currency_mismatch", "Your place's currency is no longer this line's");
  const local = localCents(Number(line.usd_cents), fx.rate);
  // The owner accepts the amount they read: a rate of another day (or none
  // named) answers the day's amount, and nothing is written.
  if (fx.source !== "identity" && req.fx_date !== fx.rate_date) {
    return fail("rate_changed", `The rate changed to ${rate4(fx.rate)}. Review and accept again`, {
      fx_rate: rate4(fx.rate), fx_date: fx.rate_date, local_cents: local,
    });
  }

  const written = await deps.write({
    fx_rate: fx.rate,
    fx_date: fx.rate_date,
    fx_source: fx.source,
    local_cents: local,
    terms_version: deps.termsVersion,
  });
  if (!written.ok) {
    if (written.code === "not_approved") return fail("not_approved", NOT_APPROVED, written.status ? { status: written.status } : undefined);
    if (written.code === "currency_mismatch") return fail("currency_mismatch", "Your place's currency is no longer this line's");
    if (written.code === "stripe_not_charging") return fail("stripe_not_charging", "Connect Stripe first");
    if (written.code === "needs_guarantor") return fail("needs_guarantor", NEEDS_GUARANTOR);
    if (written.code === "commerce_account_terminated") return fail("commerce_account_terminated", COMMERCE_ACCOUNT_TERMINATED);
    if (written.code === "not_found") return fail("not_found", "No such credit line");
    throw new Error(`place_credit_line_accept: ${written.code}`);
  }
  const after = await deps.line();
  if (!after) throw new Error("place_credit_lines: the accepted line could not be read back");
  return { ok: true, replay: written.replay, line: after };
}

/** Accepts one line; `isOwner` is canManage(access.role), decided by the door. */
export async function sendCreditLineAccept(
  admin: SupabaseClient,
  ctx: { placeId: string; user: AuthedUser; isOwner: boolean; headers: Headers },
  parsed: CreditLineAccept,
  /** The env reader and the Stripe caller; parameters only so a test can answer them. */
  deps: Pick<OnboardingRead, "env" | "stripe"> = {},
): Promise<Response> {
  const { placeId, user, isOwner, headers } = ctx;
  const livemode = paymentsLivemode(deps.env);
  const placeRes = await readVoucherPlace(admin, placeId);
  if (!placeRes.ok) return json({ ok: false, error: placeRes.error }, 500);
  const currency = String(placeRes.place?.currency ?? "MXN").toUpperCase();

  const readLine = async () => {
    const { data, error } = await admin.from("place_credit_lines").select(CREDIT_LINE_COLUMNS)
      .eq("id", parsed.line_id).eq("place_id", placeId).eq("livemode", livemode).maybeSingle();
    if (error) throw new Error(`place_credit_lines: ${error.message}`);
    return (data ?? null) as CreditLineRow | null;
  };
  // One onboarding read, fresh, only when a guard needs it.
  let onboarding: Promise<{ stripe_ready: boolean | null; credit_account_signed: boolean | null }> | null = null;
  const steps = () =>
    onboarding ??= readOnboardingState(admin, placeId, { ...deps, steps: ["stripe_ready", "credit_account_signed"], fresh: true });

  const outcome = await acceptCreditLine({
    isOwner,
    line: readLine,
    stripeCharging: async () => (await steps()).stripe_ready,
    contractSigned: async () => (await steps()).credit_account_signed,
    currency,
    termsVersion: CREDIT_TERMS_VERSION,
    rate: (cur) => usdRate(fxStore(admin), cur),
    write: (w) =>
      acceptCreditLineRow(admin, {
        ...w,
        line_id: parsed.line_id,
        place_id: placeId,
        livemode,
        by: user.id,
        by_email: user.email,
        ip: signerIp(headers),
        user_agent: (headers.get("user-agent") ?? "").slice(0, 400) || null,
      }),
  }, parsed);

  if (!outcome.ok) return creditLineError(outcome.code, outcome.error, outcome.extra);
  if (!outcome.replay) {
    console.log("[business-credit-line-accept]", JSON.stringify({
      place_id: placeId, line_id: outcome.line.id, usd_cents: outcome.line.usd_cents, local_cents: outcome.line.local_cents,
      fx_rate: outcome.line.fx_rate, fx_date: outcome.line.fx_date, terms_version: outcome.line.terms_version, livemode, by: user.id,
    }));
  }
  const [view] = lineViews([outcome.line], currency, new Map());
  return json({ ok: true, replay: outcome.replay, line: view });
}
