// The balance limit request's body, read (MESITA-5409; split out of
// credit-lines.ts, MESITA-7051). Pure: no reads, no writes.

import { isUuid } from "../places/place-id.ts";
import { type CreditLineErrorCode, NOT_IN_CATALOG_SENTENCE } from "./credit-lines.ts";

/** { request_id, usd_cents, terms_version }. `usd_cents` is the new total
 *  (MESITA-7407). `terms_version` is the version of the text the owner was
 *  shown (MESITA-5849), null when the body names none: a new request is stored
 *  only when it names the current version. */
export type CreditLineRequest = {
  request_id: string;
  usd_cents: number;
  terms_version: string | null;
};

export function parseCreditLineRequest(
  body: Record<string, unknown>,
): CreditLineRequest | { code: CreditLineErrorCode; error: string; extra?: Record<string, unknown> } {
  const requestId = body.request_id;
  if (!isUuid(requestId)) return { code: "bad_request", error: "request_id must be a uuid" };
  const usd = body.usd_cents;
  if (typeof usd !== "number" || !Number.isInteger(usd)) return { code: "amount_not_in_catalog", error: NOT_IN_CATALOG_SENTENCE };
  const terms = body.terms_version;
  if (terms !== undefined && terms !== null && (typeof terms !== "string" || terms.length === 0 || terms.length > 64)) {
    return { code: "bad_request", error: "terms_version must be a terms version" };
  }
  return { request_id: requestId.toLowerCase(), usd_cents: usd, terms_version: (terms as string | null | undefined) ?? null };
}
