// A place's onboarding state (MESITA-5549): a place sells credits only with the
// terms accepted, Stripe connected and a live balance limit. The terms come
// first; Stripe and the request in either order (MESITA-7407). The three steps, and whether a line was ever approved,
// are read from the rows that already say them; nothing is stored, so the
// state can never drift from the data:
//
//   stripe_ready           place_payment_accounts charges in the payments
//                          mode (stripeStateOf "charging", the voucher sale's rule)
//   credit_account_signed  a live loyalty_cards_contracts row at the current
//                          terms version (readContract `signed`, the Offers
//                          switch's rule; an outdated signature reads false)
//   has_approved_line      place_credit_lines_live has a row: approved,
//                          live (Stripe ready, MESITA-7407), not ended,
//                          this mode, the place's currency
//   ever_approved_line     place_credit_lines has a standard row approved and accepted
//                          (MESITA-6751) in this mode,
//                          ended or not, in the place's currency (MESITA-5865,
//                          MESITA-5895; as has_approved_line reads it): the
//                          place has held a
//                          line, so it has finished onboarding for good. The
//                          Business menu's gate is one-way and reads this;
//                          a line ended since shows on Credit, not as Onboard.
//
// The mode is always the payments one (PAYMENTS_STRIPE_MODE), never Premier's
// (STRIPE_MODE): it is read here so no caller can pass the wrong one.
//
// One reader, so the rule lives in one place (MESITA-5633):
//   business-place-get                    the four steps, from the stored rows
//   business-identity-get                 ever_approved_line for every place
//                                         listed (everApprovedLineByPlace)
//   business-credit-line-request          credit_account_signed
//   credit-line-go-live.ts                stripe_ready fresh, credit_account_signed
//   business-payments-get                 blocked_by, over the account and the
//                                         agreement the page already read
//
// Fresh (MESITA-5633): place_payment_accounts is a snapshot that
// business-payments-get and the Connect receiver's account.updated refresh.
// A door that would refuse on it asks Stripe
// first: a stored row that does not charge yet in this mode is re-read from
// Stripe and stored (refreshAccount) before the step answers "no". A row that
// already charges is trusted as stored (the voucher sale's rule), and a place
// with no account in this mode has nothing to ask Stripe about. When Stripe
// cannot be asked the step is unknown (null), never a false "Connect Stripe
// first".

import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorMessage } from "../core/errors.ts";
import { paymentsLivemode, paymentsStripeKey, type ReadEnv, type StripeCall, stripeClient } from "../integrations/stripe/stripe.ts";
import { readPlaces } from "../places/place-read.ts";
import { readAccount, refreshAccount } from "./payments.ts";
import { type ContractView, readContract } from "./payments-terms.ts";
import { stripeStateByPlace, stripeStateOf } from "./payments-stripe-state.ts";

/** Each step is `null` when its read failed: "unknown", never a false "no"
 *  (as `can_sell` has always answered). */
export type OnboardingState = {
  stripe_ready: boolean | null;
  credit_account_signed: boolean | null;
  has_approved_line: boolean | null;
  /** MESITA-5865: a line was ever approved in this mode, ended or not. */
  ever_approved_line: boolean | null;
};
export type OnboardingStep = keyof OnboardingState;

export type OnboardingRead<K extends OnboardingStep = OnboardingStep> = {
  /** The steps to read; the others are neither read nor answered. Default: all four. */
  steps?: readonly K[];
  /** Ask Stripe before stripe_ready answers "no" (Fresh, above). */
  fresh?: boolean;
  /** The place's account row, when the caller already read (and refreshed)
   *  it: stripe_ready is derived from it, with no second read. */
  account?: PromiseLike<{ charges_enabled?: unknown; livemode?: unknown } | null>;
  /** The place's agreement, when the caller already read it. */
  contract?: PromiseLike<ContractView>;
  /** The env reader and the Stripe caller: parameters only so a test can set
   *  the two Stripe modes apart and answer for Stripe. */
  env?: ReadEnv;
  stripe?: StripeCall | null;
};

// MESITA-7712: the two-argument place_credit_lines_live is the standard lines,
// so this step is the balance limit; Mesita Capital alone sells no credit.
async function hasApprovedLine(admin: SupabaseClient, placeId: string, livemode: boolean): Promise<boolean | null> {
  const { data, error } = await admin.rpc("place_credit_lines_live", { p_place_id: placeId, p_livemode: livemode }).select("id").limit(1);
  if (error) {
    console.error(`[onboarding-state] place_credit_lines_live (${placeId}): ${error.message}`);
    return null;
  }
  return ((data ?? []) as unknown[]).length > 0;
}

/** Which of these places ever held a credit line approved in this mode,
 *  ended or not (MESITA-5865), in one pair of reads. MESITA-5895: only a line
 *  in the place's own currency counts, as place_credit_lines_live compares it
 *  (l.currency = lower(p.currency)): a line approved in an earlier currency
 *  opens nothing, so the gate fails closed like has_approved_line. `null`
 *  when either read fails. MESITA-7752: only a standard line counts. An owner
 *  can ask for Mesita Capital in setup, and it never finishes setup. */
export async function everApprovedLineByPlace(
  admin: SupabaseClient,
  ids: readonly string[],
  livemode: boolean,
): Promise<Map<string, boolean> | null> {
  const out = new Map<string, boolean>();
  if (ids.length === 0) return out;
  const [lines, places] = await Promise.all([
    admin.from("place_credit_lines")
      .select("place_id, currency")
      .in("place_id", [...ids])
      .eq("livemode", livemode)
      .eq("status", "approved")
      .eq("kind", "standard")
      // MESITA-6751: a limit that never went live was never held.
      .not("accepted_at", "is", null),
    readPlaces(admin, "id, currency").in("id", [...ids]),
  ]);
  const error = lines.error ?? places.error;
  if (error) {
    console.error(`[onboarding-state] approved lines (${ids.length} ids): ${error.message}`);
    return null;
  }
  const currency = new Map(((places.data ?? []) as { id: string; currency: string | null }[])
    .map((p) => [p.id, String(p.currency ?? "").toLowerCase()]));
  const held = new Set(((lines.data ?? []) as { place_id: string; currency: string | null }[])
    .filter((r) => !!r.currency && r.currency === currency.get(r.place_id))
    .map((r) => r.place_id));
  for (const id of ids) out.set(id, held.has(id));
  return out;
}

/** stripe_ready; rejects when a read fails (the caller answers null). */
async function stripeReady(admin: SupabaseClient, placeId: string, livemode: boolean, opts: OnboardingRead): Promise<boolean | null> {
  if (opts.account) return stripeStateOf(await opts.account, livemode) === "charging";
  if (!opts.fresh) {
    const states = await stripeStateByPlace(admin, [placeId], livemode);
    return states ? states.get(placeId) === "charging" : null;
  }
  const row = await readAccount(admin, placeId);
  const stored = stripeStateOf(row, livemode);
  if (!row || stored !== "onboarding") return stored === "charging";
  let stripe = opts.stripe;
  if (stripe === undefined) {
    const key = paymentsStripeKey(opts.env);
    stripe = key ? stripeClient(key) : null;
  }
  if (!stripe) throw new Error("no Stripe key to ask with");
  return (await refreshAccount(admin, stripe, row, livemode)).charges_enabled === true;
}

/** One place's steps, read together. Never throws: a step whose read failed
 *  is null. */
export async function readOnboardingState<K extends OnboardingStep = OnboardingStep>(
  admin: SupabaseClient,
  placeId: string,
  opts: OnboardingRead<K> = {},
): Promise<Pick<OnboardingState, K>> {
  const livemode = paymentsLivemode(opts.env);
  const unknown = (step: string) => (err: unknown) => {
    console.error(`[onboarding-state] ${step} (${placeId}): ${errorMessage(err)}`);
    return null;
  };
  const readers: Record<OnboardingStep, () => Promise<boolean | null>> = {
    stripe_ready: () => stripeReady(admin, placeId, livemode, opts).catch(unknown("stripe")),
    credit_account_signed: () =>
      Promise.resolve(opts.contract ?? readContract(admin, placeId)).then((c) => c.signed).catch(unknown("contract")),
    has_approved_line: () => hasApprovedLine(admin, placeId, livemode).catch(unknown("line")),
    ever_approved_line: () =>
      everApprovedLineByPlace(admin, [placeId], livemode).then((m) => (m ? m.get(placeId) ?? false : null)).catch(unknown("ever")),
  };
  const steps: readonly OnboardingStep[] = opts.steps ?? ["stripe_ready", "credit_account_signed", "has_approved_line", "ever_approved_line"];
  const answers = await Promise.all(steps.map((step) => readers[step]()));
  return Object.fromEntries(steps.map((step, i) => [step, answers[i]])) as Pick<OnboardingState, K>;
}
