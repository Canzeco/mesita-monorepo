import { z } from "zod";

import { callBusiness } from "@/lib/edge";

// The balance limit's doors (web-business lib/api/payments.ts
// signLoyaltyCardsContract; lib/api/credit.ts withdrawCreditLine,
// markCreditDecisionSeen). A request is sent from the web console.

/** The Commerce account; `signed` only at the current terms version. */
export type LoyaltyCardsContract = {
  signed: boolean;
  outdated?: boolean;
  /** MESITA-7108: the place has a new owner, who has not signed. */
  new_owner?: boolean;
  signed_at: string | null;
  terms_version: string | null;
  text?: string;
  signed_by_email?: string | null;
  signed_text?: string | null;
  signed_by_mesita?: boolean;
};

export const contractSchema = z
  .object({
    signed: z.boolean().catch(false),
    outdated: z.boolean().optional().catch(undefined),
    new_owner: z.boolean().optional().catch(undefined),
    signed_at: z.string().nullish().catch(null),
    terms_version: z.string().nullish().catch(null),
    text: z.string().optional().catch(undefined),
    signed_by_email: z.string().nullish().catch(null),
    signed_text: z.string().nullish().catch(null),
    signed_by_mesita: z.boolean().optional().catch(undefined),
  })
  .transform((c): LoyaltyCardsContract => ({ ...c, signed_at: c.signed_at ?? null, terms_version: c.terms_version ?? null }));

/** MESITA-7561: `currency` is the owner's pick in the terms (MXN, USD or CAD); the signature locks it. */
export async function signContract(placeId: string, currency?: string): Promise<LoyaltyCardsContract> {
  const r = await callBusiness("business-loyalty-cards-contract-sign", { place_id: placeId, ...(currency ? { currency } : {}) }, z.object({ contract: contractSchema }));
  return r.contract;
}

/** Withdraws a request still waiting for Mesita. */
export async function withdrawLine(placeId: string, lineId: string, kind?: "special"): Promise<void> {
  await callBusiness("business-credit-line-withdraw", { place_id: placeId, line_id: lineId, ...(kind ? { kind } : {}) }, z.object({}).passthrough());
}

/** The page showed Mesita's decision on this line. `kind` (MESITA-7726):
 *  "special" for a Future Sales capacity request; absent is the balance limit. */
export async function markDecisionSeen(placeId: string, lineId: string, kind?: "special"): Promise<void> {
  await callBusiness("business-credit-line-seen", { place_id: placeId, line_id: lineId, ...(kind ? { kind } : {}) }, z.object({}).passthrough());
}
