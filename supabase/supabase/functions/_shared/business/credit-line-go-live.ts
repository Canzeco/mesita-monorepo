// An approved balance limit goes live (MESITA-7407, Pato 2026-12-18).
//
// A limit is live when Mesita approved it AND the place's Stripe account takes
// payments, whichever comes last. The owner already accepted the terms by
// sending the request, so nobody clicks again: the server asks at the three
// moments one of the two may have just become true.
//
//   admin-credit-line-decide   right after an approval
//   webhook-stripe-event       account.updated, once the account charges
//   business-payments-get      the Payments page, the safety net
//
// The day's ECB rate is fixed here, on the increase alone: local_cents =
// (usd_cents − raises_from_usd_cents) at that rate. The part already live
// keeps the rate it got. The acceptance on record is the request's: who sent
// it, from where (request_ip, request_user_agent), never whoever is reading.
// The write is place_credit_line_accept, under the row lock, which checks the
// state, the currency, Stripe and the guarantor again and answers a second
// call with the one on record.
//
// PAY BILL IS ALWAYS ON (MESITA-7661, Pato 2026-12-22): a place with a live
// limit owes food, and guests spend their credits by paying the bill. So the
// moment a limit is live this also stores both of Pay Bill's switches On
// (`cash_payments`, `pay_cards`): the owner has no switch for either and
// business-payment-set refuses Off. Stripe charges by then, so the SQL Stripe
// guard lets `pay_cards` through. A failed write is logged and never undoes
// the limit.
//
// SMALL AND MEDIUM START ON, BIG STARTS OFF (MESITA-7697, Pato 2026-12-22:
// setup should feel without risk, and turning Big on is the owner's own
// choice; MESITA-8092: Medium starts where Small does). This is the one
// place a voucher switch gets its first value. The columns are born
// false; the place's FIRST live limit stores Small and Medium On, with the
// two switches the owner's own voucher switch would set (offerPatch:
// `prepayments`, `stripe_payments`). Big is never written here, so it stays Off until the
// owner turns it on in Commerce › Sell. A raise (raises_from_usd_cents > 0)
// or a second call writes no voucher switch: an owner's later choice is never
// undone. The terms and Stripe were checked above, so both SQL guards pass.
//
// TWO CAPACITIES (MESITA-7712). A standard and a special line may each wait
// for Stripe at once, and each goes live by itself: its own row, its own
// increase, its own terms. Asked with a kind, only that kind is tried (the
// decision's own). Asked with none, as the webhook and the Payments page do,
// both are tried, standard first. A special line going live stores Pay Bill On
// like any live capacity (guests spend credit of either kind by paying the
// bill) and NEVER a voucher switch: Small sells the place's own credit, under
// the balance limit.

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { paymentsLivemode } from "../integrations/stripe/stripe.ts";
import { readVoucherPlace } from "../wallet/wallet.ts";
import { type FxError, type FxRate, fxStore, localCents, usdRate } from "./fx.ts";
import { type OnboardingRead, readOnboardingState } from "./onboarding-state.ts";
import { acceptCreditLineRow, CAPACITY_KINDS, type CapacityKind, capacityKindOf, CREDIT_LINE_COLUMNS, type CreditLineRow } from "./credit-lines.ts";
import { OPEN_ACCOUNT, OPEN_ACCOUNT_STATUS } from "./commerce-accounts.ts";
import { writePlaceSwitches } from "../places/place-doc.ts";

type Deps = Pick<OnboardingRead, "env" | "stripe"> & {
  /** The day's rate; a parameter only so a test can answer it. */
  rate?: (currency: string) => Promise<FxRate | FxError>;
  /** MESITA-7712: try this kind alone; with none, both. */
  kind?: CapacityKind;
};

type WaitingRow = CreditLineRow & {
  signed_by: string | null;
  request_ip: string | null;
  request_user_agent: string | null;
};

/** The increase a request adds, in US cents. */
export function increaseUsdCents(row: { usd_cents: number | null; raises_from_usd_cents?: number | null }): number {
  return Number(row.usd_cents ?? 0) - Number(row.raises_from_usd_cents ?? 0);
}

/** What the end of Commerce setup stores for the vouchers (MESITA-7697): Small
 *  and Medium On (Medium since MESITA-8092: its switch starts where Small's
 *  is), and the two switches that follow a voucher On. Big has no key here:
 *  it starts Off and only the owner turns it on. */
export const SETUP_VOUCHERS = { voucher_200: true, voucher_1000: true, prepayments: true, stripe_payments: true } as const;

/** The place's first limit, the end of setup; a raise builds on a live one. */
function firstLimit(row: { raises_from_usd_cents?: number | null }): boolean {
  return Number(row.raises_from_usd_cents ?? 0) === 0;
}

/** Puts the place's approved limit live when everything it waits for is true.
 *  Answers whether one went live in this call; throws when a read fails. */
export async function putApprovedLimitLive(admin: SupabaseClient, placeId: string, deps: Deps = {}): Promise<boolean> {
  const livemode = paymentsLivemode(deps.env);
  // One read for both kinds: at most one line of each waits (a higher one is
  // asked for only once the one before is live).
  const { data, error } = await admin.from("place_credit_lines")
    .select(`${CREDIT_LINE_COLUMNS}, signed_by, request_ip, request_user_agent, ${OPEN_ACCOUNT}`)
    .eq("place_id", placeId).eq(OPEN_ACCOUNT_STATUS, "open").eq("livemode", livemode)
    .eq("status", "approved").is("accepted_at", null).is("ended_at", null)
    .order("signed_at", { ascending: true }).limit(10);
  if (error) throw new Error(`place_credit_lines: ${error.message}`);
  const waiting = (data ?? []) as WaitingRow[];
  let live = false;
  for (const kind of deps.kind ? [deps.kind] : CAPACITY_KINDS) {
    // A row is only ever put live in its own pipeline.
    const line = waiting.find((r) => capacityKindOf(r) === kind);
    if (line && await putLineLive(admin, placeId, livemode, kind, line, deps)) live = true;
  }
  return live;
}

/** One waiting line, put live. */
async function putLineLive(admin: SupabaseClient, placeId: string, livemode: boolean, kind: CapacityKind, line: WaitingRow, deps: Deps): Promise<boolean> {
  const log = (outcome: string, extra: Record<string, unknown> = {}) =>
    console.log("[balance-limit-live]", JSON.stringify({ place_id: placeId, line_id: line.id, usd_cents: line.usd_cents, outcome, ...(kind === "special" ? { kind } : {}), ...extra }));

  const steps = await readOnboardingState(admin, placeId, {
    env: deps.env, stripe: deps.stripe, steps: ["stripe_ready", "credit_account_signed"], fresh: true,
  });
  if (!steps.stripe_ready) return log(steps.stripe_ready === null ? "stripe_unread" : "waits_for_stripe"), false;
  if (!steps.credit_account_signed) return log("needs_contract"), false;
  if (!line.signed_by) return log("no_requester"), false;

  const place = await readVoucherPlace(admin, placeId);
  if (!place.ok) throw new Error(place.error);
  const currency = String(place.place?.currency ?? "MXN");
  if (currency.toLowerCase() !== line.currency.toLowerCase()) return log("currency_mismatch"), false;

  const fx = await (deps.rate ?? ((cur: string) => usdRate(fxStore(admin), cur)))(currency.toUpperCase());
  if (!fx.ok) return log(fx.code), false;

  const local = localCents(increaseUsdCents(line), fx.rate);
  const written = await acceptCreditLineRow(admin, {
    line_id: line.id,
    place_id: placeId,
    livemode,
    fx_rate: fx.rate,
    fx_date: fx.rate_date,
    fx_source: fx.source,
    local_cents: local,
    // The terms are the ones the owner accepted with the request.
    terms_version: line.terms_version,
    by: line.signed_by,
    by_email: line.signed_by_email,
    ip: line.request_ip,
    user_agent: line.request_user_agent,
  });
  if (!written.ok) return log(written.code), false;
  log(written.replay ? "already_live" : "live", { local_cents: local, fx_date: fx.rate_date });
  const on = await writePlaceSwitches(admin, placeId, { cash_payments: true, pay_cards: true, updated_at: new Date().toISOString(), updated_by: line.signed_by });
  if (on.error) log("pay_bill_on_failed", { error: on.error.message });
  if (!written.replay && kind === "standard" && firstLimit(line)) {
    const small = await writePlaceSwitches(admin, placeId, { ...SETUP_VOUCHERS, updated_at: new Date().toISOString(), updated_by: line.signed_by });
    if (small.error) log("small_on_failed", { error: small.error.message });
  }
  return !written.replay;
}
