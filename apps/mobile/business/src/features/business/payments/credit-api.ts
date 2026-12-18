import { z } from "zod";

import { callBusiness, EdgeError } from "@/lib/edge";

import { failed } from "./rules";
import { readCreditLines, type AnswerValue, type CreditLineView } from "./credit";

// Credit's doors (web-business lib/api/payments.ts signLoyaltyCardsContract;
// lib/api/credit.ts requestCreditLine, acceptCreditLine, withdrawCreditLine,
// markCreditDecisionSeen).

/** The Commerce agreement; `signed` only at the current terms version. */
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

export async function signContract(placeId: string): Promise<LoyaltyCardsContract> {
  const r = await callBusiness("business-loyalty-cards-contract-sign", { place_id: placeId }, z.object({ contract: contractSchema }));
  return r.contract;
}

/** Sends (signs) a credit line request; idempotent on `requestId`. */
export async function requestLine(
  placeId: string,
  body: { requestId: string; usdCents: number; fxDate: string | null; termsVersion: string; questionnaire: Record<string, AnswerValue> | null; lang: string },
): Promise<CreditLineView | null> {
  const r = await callBusiness(
    "business-credit-line-request",
    {
      place_id: placeId,
      request_id: body.requestId,
      usd_cents: body.usdCents,
      fx_date: body.fxDate,
      terms_version: body.termsVersion,
      ...(body.questionnaire ? { questionnaire: body.questionnaire } : {}),
      lang: body.lang,
    },
    z.object({ line: z.unknown() }).passthrough(),
  );
  return readCreditLines([r.line])[0] ?? null;
}

/** MESITA-6751: the owner accepts a line Mesita approved, at the rate date
 *  and terms version the screen showed; the line is live from then. */
export async function acceptLine(placeId: string, body: { lineId: string; fxDate: string | null; termsVersion: string }): Promise<CreditLineView | null> {
  const r = await callBusiness(
    "business-credit-line-accept",
    { place_id: placeId, line_id: body.lineId, fx_date: body.fxDate, terms_version: body.termsVersion },
    z.object({ line: z.unknown() }).passthrough(),
  );
  return readCreditLines([r.line])[0] ?? null;
}

/** Withdraws a request still waiting for Mesita. */
export async function withdrawLine(placeId: string, lineId: string): Promise<void> {
  await callBusiness("business-credit-line-withdraw", { place_id: placeId, line_id: lineId }, z.object({}).passthrough());
}

/** The page showed Mesita's decision on this line. */
export async function markDecisionSeen(placeId: string, lineId: string): Promise<void> {
  await callBusiness("business-credit-line-seen", { place_id: placeId, line_id: lineId }, z.object({}).passthrough());
}

/** A call as the Credit decisions read it: a refusal keeps its code and its
 *  extra fields (rate_changed's rate, request_limit's retry_at). */
export async function attemptCredit<T>(p: Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string; code: string | null; extra: Record<string, unknown> | null }> {
  try {
    return { ok: true, data: await p };
  } catch (err) {
    const f = failed(err);
    return { ok: false, error: f.error, code: f.code ?? null, extra: err instanceof EdgeError && err.kind === "refusal" ? err.body : null };
  }
}
