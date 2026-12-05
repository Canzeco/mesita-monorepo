// The partners site (MESITA-5772, partners.mesita.ai): the signed-in guest's
// own partner standing, the Stripe onboarding link and the code. The rules
// are the server's (supabase/supabase/functions/_shared/partners/); every
// call answers 404 `not_available` while `genesis_partners` is off.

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
  stripe_status: PartnerStripeStatus;
  partner_code: PartnerCode | null;
};

/** A refusal's sentence in both languages, as the partner functions send it. */
export type PartnerSentence = { en: string; es: string };

/** The program is off on the server (`genesis_partners`). */
export function isPartnersOff(err: unknown): boolean {
  return err instanceof EFError && err.status === 404 && err.code === "not_available";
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

/** consumer-partner-get: is the guest a partner, their Stripe status, their code. */
export async function apiPartnerGet(client: SupabaseClient): Promise<PartnerStanding> {
  return await invokeEF<PartnerStanding>(client, "consumer-partner-get", {});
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

/** consumer-partner-code-create: stores the word in capitals for 12 months.
 *  A partner who already has a live code gets 409 `has_active_code` with it. */
export async function apiPartnerCodeCreate(
  client: SupabaseClient,
  code: string,
): Promise<{ partner_code: PartnerCode }> {
  return await invokeEF(client, "consumer-partner-code-create", { code });
}
