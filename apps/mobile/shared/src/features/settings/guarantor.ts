import { z } from "zod";

import { callEdge, EdgeError, oneOf } from "@/lib/edge";
import { guestTag } from "@/lib/i18n/date-tag";
import { webReturnUrl } from "@/lib/web-return";

// A GUARANTOR'S LINK (MESITA-7125): what it shows (consumer-guarantor-link-get)
// and the signature (consumer-guarantor-sign). The person is the signed-in
// account, whose phone was proved by a code; the server checks that, the name
// and the version, and stores who, when and the exact text.

const link = z.object({
  state: oneOf("open", "signed"),
  place_name: z.string(),
  asked_by: z.string().nullish().catch(null),
  terms_version: z.string(),
  text: z.string().min(1),
  signed_at: z.string().nullish().catch(null),
});
export type GuarantorLink = z.infer<typeof link>;

export function readGuarantorLink(key: string, signal?: AbortSignal): Promise<GuarantorLink> {
  return callEdge("consumer-guarantor-link-get", { key }, z.object({ link }), { signal }).then((r) => r.link);
}

export async function signAsGuarantor(key: string, input: { legalName: string; email: string; termsVersion: string }): Promise<void> {
  await callEdge(
    "consumer-guarantor-sign",
    { key, legal_name: input.legalName.trim(), email: input.email.trim() || null, terms_version: input.termsVersion },
    z.object({ signed_at: z.string() }).passthrough(),
    { mutation: true },
  );
}

export const guarantorRefusal = (err: unknown): string => (err instanceof EdgeError ? err.code : "");

// THE DEBT THEY ANSWER FOR (MESITA-7130), once the place's Commerce account
// ended: read by their own link's key, or by the account their notice names.
// The server answers only the person who signed; anyone else gets not_found.

const debt = z.object({
  commerce_account_id: z.string(),
  place_name: z.string(),
  status: oneOf("payment_due", "in_collection", "clearing", "settled"),
  owed_cents: z.number(),
  currency: z.string(),
  ended_at: z.string(),
  signed_at: z.string(),
  quote: z.object({ fee_cents: z.number(), late_cents: z.number(), total_cents: z.number() }).nullish().catch(null),
  blocked: z.string().nullish().catch(null),
  payment: z.object({ status: z.string(), total_cents: z.number(), available_on: z.string().nullish(), paid_at: z.string().nullish() }).nullish().catch(null),
});
export type GuarantorDebt = z.infer<typeof debt>;
export type GuarantorDebtOf = { key: string } | { commerce_account_id: string };

/** Null: not theirs, the account is open, or Mesita has not turned this on. */
export async function readGuarantorDebt(of: GuarantorDebtOf, signal?: AbortSignal): Promise<GuarantorDebt | null> {
  try {
    return (await callEdge("consumer-guarantor-debt-get", of, z.object({ debt }), { signal })).debt;
  } catch (err) {
    if (["not_found", "not_available", "bad_request"].includes(guarantorRefusal(err))) return null;
    throw err;
  }
}

/** Where Checkout comes back: the account, never the link's key. */
export const guarantorDebtPath = (accountId: string): string => `/me/guarantor?account=${accountId}`;

/** Opens the Checkout for the whole debt; its address. */
export function startGuarantorDebt(accountId: string): Promise<string> {
  return callEdge(
    "consumer-guarantor-debt-start",
    { commerce_account_id: accountId, return_url: webReturnUrl(guarantorDebtPath(accountId)), lang: guestTag() },
    z.object({ url: z.string().url() }).passthrough(),
    { mutation: true },
  ).then((r) => r.url);
}
