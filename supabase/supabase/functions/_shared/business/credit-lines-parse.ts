// Credit lines: the request and accept bodies, read (MESITA-5409; split out
// of credit-lines.ts, MESITA-7051). Pure: no reads, no writes.

import { questionnaireLanguage, type QuestionnaireLanguage } from "./credit-questionnaire.ts";
import { isUuid } from "../places/place-id.ts";
import { type CreditLineErrorCode, NOT_IN_CATALOG_SENTENCE } from "./credit-lines.ts";

/** A request's body, read: { place_id, request_id, usd_cents, fx_date,
 *  terms_version, questionnaire }. `answers` is the body's `questionnaire` as
 *  it came (null with none), unchecked: requestCreditLine compares a replay
 *  with the stored row first and checks only a new request against the list
 *  (MESITA-5651). `terms_version` is the version of the text the owner was
 *  shown (MESITA-5849), null when the body names none: a new request is
 *  stored only when it names the current version. `lang` is the console's
 *  language (MESITA-5955): the questionnaire's refusals read in it; English
 *  when the body names none. The stored words are English (MESITA-5956). */
export type CreditLineRequest = {
  request_id: string;
  usd_cents: number;
  fx_date: string | null;
  terms_version: string | null;
  answers?: unknown;
  lang?: QuestionnaireLanguage;
};

export function parseCreditLineRequest(
  body: Record<string, unknown>,
): CreditLineRequest | { code: CreditLineErrorCode; error: string; extra?: Record<string, unknown> } {
  const requestId = body.request_id;
  if (!isUuid(requestId)) return { code: "bad_request", error: "request_id must be a uuid" };
  const usd = body.usd_cents;
  if (typeof usd !== "number" || !Number.isInteger(usd)) return { code: "amount_not_in_catalog", error: NOT_IN_CATALOG_SENTENCE };
  const fxDate = body.fx_date;
  if (fxDate !== undefined && fxDate !== null && (typeof fxDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(fxDate))) {
    return { code: "bad_request", error: "fx_date must be YYYY-MM-DD" };
  }
  const terms = body.terms_version;
  if (terms !== undefined && terms !== null && (typeof terms !== "string" || terms.length === 0 || terms.length > 64)) {
    return { code: "bad_request", error: "terms_version must be a terms version" };
  }
  return {
    request_id: requestId.toLowerCase(),
    usd_cents: usd,
    fx_date: (fxDate as string | null | undefined) ?? null,
    terms_version: (terms as string | null | undefined) ?? null,
    answers: body.questionnaire ?? null,
    lang: questionnaireLanguage(body.lang),
  };
}

/** business-credit-line-accept's body, read: the line, and the rate date and
 *  terms version the owner was shown (null when the body names none). */
export type CreditLineAccept = { line_id: string; fx_date: string | null; terms_version: string | null };

export function parseCreditLineAccept(
  body: Record<string, unknown>,
): CreditLineAccept | { code: CreditLineErrorCode; error: string } {
  const lineId = body.line_id;
  if (!isUuid(lineId)) return { code: "bad_request", error: "line_id must be a uuid" };
  const fxDate = body.fx_date;
  if (fxDate !== undefined && fxDate !== null && (typeof fxDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(fxDate))) {
    return { code: "bad_request", error: "fx_date must be YYYY-MM-DD" };
  }
  const terms = body.terms_version;
  if (terms !== undefined && terms !== null && (typeof terms !== "string" || terms.length === 0 || terms.length > 64)) {
    return { code: "bad_request", error: "terms_version must be a terms version" };
  }
  return {
    line_id: lineId.toLowerCase(),
    fx_date: (fxDate as string | null | undefined) ?? null,
    terms_version: (terms as string | null | undefined) ?? null,
  };
}
