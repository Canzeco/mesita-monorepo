// Me › Partners (MESITA-5772, in Me since MESITA-6280): the signed-in
// guest's own partner standing, the Stripe onboarding link and the code.
// The rules are the server's (supabase/supabase/functions/_shared/partners/);
// every call answers 404 `not_available` while `genesis_partners` is off.

import type { SupabaseClient } from "@supabase/supabase-js";
import { EFError, invokeEF } from "./_invoke";

/** Where the partner's Stripe account stands (Admin uses the same words). */
export type PartnerStripeStatus = "none" | "onboarding" | "ready";

/** The live code with its expiry, or else the newest one with why it ended. */
export type PartnerCode = {
  code: string;
  status: "active" | "expired" | "deactivated";
  created_at: string;
  expires_at: string;
  ended_at: string | null;
};

export type PartnerStanding = {
  partner: boolean;
  /** The guest was a partner and left (or was removed from) the program. */
  deactivated: boolean;
  stripe_status: PartnerStripeStatus;
  partner_code: PartnerCode | null;
};

/** A refusal's sentence in both languages, as the partner functions send it. */
export type PartnerSentence = { en: string; es: string };

/** The program is off on the server (`genesis_partners`). */
export function isPartnersOff(err: unknown): boolean {
  return err instanceof EFError && err.status === 404 && err.code === "not_available";
}

/** The guest has no partners row yet (never generated a code nor started
 *  Stripe). The list reads answer 403 `not_partner` until they do. */
export function isNotPartner(err: unknown): boolean {
  return err instanceof EFError && err.status === 403 && err.code === "not_partner";
}

/** The sentence a refusal carries, when it carries one. */
export function partnerSentence(err: unknown): PartnerSentence | null {
  if (!(err instanceof EFError)) return null;
  const message = err.body?.message;
  if (
    message &&
    typeof message === "object" &&
    typeof (message as PartnerSentence).en === "string" &&
    typeof (message as PartnerSentence).es === "string"
  ) {
    return message as PartnerSentence;
  }
  return null;
}

/** consumer-partner-get: is the guest a partner (or one who left), their
 *  Stripe status, their code. */
export async function apiPartnerGet(client: SupabaseClient): Promise<PartnerStanding> {
  const res = await invokeEF<PartnerStanding>(client, "consumer-partner-get", {});
  return { ...res, deactivated: res.deactivated === true };
}

/** consumer-partner-onboarding-start: makes the guest a partner on the first
 *  call and answers a fresh Stripe-hosted onboarding link that returns to
 *  `returnUrl` (an https address on mesita.ai or a subdomain). */
export async function apiPartnerOnboardingStart(
  client: SupabaseClient,
  returnUrl: string,
): Promise<{ url: string; stripe_status: PartnerStripeStatus }> {
  return await invokeEF(client, "consumer-partner-onboarding-start", { return_url: returnUrl });
}

/** consumer-partner-code-create: Mesita draws the guest a code that works
 *  for 12 months, making them a partner on the way (MESITA-6280). A partner
 *  who already has a live code gets 409 `has_active_code` with it. */
export async function apiPartnerCodeCreate(client: SupabaseClient): Promise<{ partner_code: PartnerCode }> {
  return await invokeEF(client, "consumer-partner-code-create", {});
}

/** The symbols Mesita draws a code from (the server's PARTNER_CODE_ALPHABET):
 *  no vowels, none of 0 O 1 I L. */
const DRAWN_CODE_RE = /^[BCDFGHJKMNPQRSTVWXYZ2-9]{8}$/;

/** A code Mesita drew (8 symbols of its alphabet), as opposed to a word a
 *  partner typed before MESITA-6280. Pure. */
export function isGeneratedCode(code: string): boolean {
  return DRAWN_CODE_RE.test(code);
}

/** A code as the page shows it: a drawn one grouped XXXX-XXXX for reading
 *  aloud, any other exactly as stored. Copy and Share send the code itself. */
export function displayPartnerCode(code: string): string {
  return isGeneratedCode(code) ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

// ── The purchases and the payouts (MESITA-5788) ─────────────────────────────
// The server's reads are MESITA-5743's (_shared/partners/reads.ts). Every
// amount is integer minor units with its currency, in the server's Stripe
// mode only; `test_mode` says that mode is Stripe's test mode.

/** Where a commission stands (partner_commissions.status). */
export type PartnerCommissionStatus = "pending" | "transferred" | "reversed" | "owed_back" | "void";

/** What a purchase was: a place added (with a plan's year or not), a new Pro
 *  or Max year, an upgrade to Max, or a renewal. */
export type PartnerBought = "place_create" | "pro" | "max" | "upgrade" | "renewal";

/** One purchase that used the partner's code, with its commission. */
export type PartnerPurchase = {
  id: string;
  created_at: string;
  code: string;
  bought: PartnerBought;
  plan: "pro" | "max" | null;
  place_name: string | null;
  amount_paid_cents: number;
  commission_cents: number;
  currency: string;
  status: PartnerCommissionStatus;
};

/** One transfer Mesita made to the partner's Stripe account. */
export type PartnerTransfer = {
  id: string;
  transfer_id: string;
  created_at: string;
  transferred_at: string | null;
  reversed_at: string | null;
  amount_cents: number;
  currency: string;
  status: PartnerCommissionStatus;
};

/** consumer-partner-purchases-list: every purchase that used the partner's
 *  codes, newest first. */
export async function apiPartnerPurchasesList(
  client: SupabaseClient,
): Promise<{ test_mode: boolean; purchases: PartnerPurchase[] }> {
  return await invokeEF(client, "consumer-partner-purchases-list", {});
}

/** consumer-partner-payouts-list: the transfers, newest first, and whether
 *  the partner's Stripe Express dashboard can be opened. A read makes no
 *  Stripe call (MESITA-5894). */
export async function apiPartnerPayoutsList(
  client: SupabaseClient,
): Promise<{ test_mode: boolean; transfers: PartnerTransfer[]; dashboard: boolean }> {
  const res = await invokeEF<{ test_mode: boolean; transfers: PartnerTransfer[]; dashboard?: unknown }>(
    client,
    "consumer-partner-payouts-list",
    {},
  );
  return { test_mode: res.test_mode, transfers: res.transfers, dashboard: res.dashboard === true };
}

/** The button's tap: a fresh one-time login link into the Express
 *  dashboard (Stripe's links are single use), or null when Stripe refuses
 *  one or there is none to open. */
export async function apiPartnerDashboardLink(client: SupabaseClient): Promise<string | null> {
  const res = await invokeEF<{ dashboard_url?: unknown }>(client, "consumer-partner-payouts-list", {
    dashboard_link: true,
  });
  return typeof res.dashboard_url === "string" ? res.dashboard_url : null;
}

/** A commission the partner keeps: on its way or paid. A reversed one
 *  (reversed, owed_back) and one never due (void) count for nothing. */
export function commissionCounts(status: PartnerCommissionStatus): boolean {
  return status === "pending" || status === "transferred";
}

/** The commissions the partner keeps, summed per currency (never across
 *  currencies), in the order each currency first appears. Pure. */
export function commissionTotals(
  purchases: Pick<PartnerPurchase, "commission_cents" | "currency" | "status">[],
): { currency: string; cents: number }[] {
  const totals = new Map<string, number>();
  for (const p of purchases) {
    const currency = p.currency.toUpperCase();
    const cents = commissionCounts(p.status) ? p.commission_cents : 0;
    totals.set(currency, (totals.get(currency) ?? 0) + cents);
  }
  return [...totals].map(([currency, cents]) => ({ currency, cents }));
}
