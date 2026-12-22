// The balance limit request's body, read (MESITA-5409; split out of
// credit-lines.ts, MESITA-7051). Pure: no reads, no writes.

import { isUuid } from "../places/place-id.ts";
import { BAD_KIND_SENTENCE, type CapacityKind, type CreditLineErrorCode, NOT_IN_CATALOG_SENTENCE, parseCapacityKind } from "./credit-lines.ts";

/** { request_id, usd_cents, terms_version, kind? }. `usd_cents` is the new
 *  total (MESITA-7407). `terms_version` is the version of the text the owner
 *  was shown (MESITA-5849), null when the body names none: a new request is
 *  stored only when it names the current version. `kind` (MESITA-7712) is the
 *  capacity asked for; a body that names none parses to no key, which every
 *  reader takes as standard. */
export type CreditLineRequest = {
  request_id: string;
  usd_cents: number;
  terms_version: string | null;
  kind?: CapacityKind;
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
  const kind = parseCapacityKind(body.kind);
  if (kind === null) return { code: "bad_request", error: BAD_KIND_SENTENCE };
  return {
    request_id: requestId.toLowerCase(),
    usd_cents: usd,
    terms_version: (terms as string | null | undefined) ?? null,
    // Standard stays keyless: the parsed request of a body with no kind is
    // what it was before kinds existed.
    ...(kind === "special" ? { kind } : {}),
  };
}
