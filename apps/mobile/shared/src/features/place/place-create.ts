import { z } from "zod";

import { moneyLabel } from "@/generated/shared/lib/money";
import { EdgeError, callEdge, oneOf } from "@/lib/edge";

import { partnerStartRefusal, type PartnerCodeRefusal, type PartnerSentence } from "./partner-code";

// A NEW PLACE COSTS A PRICE (MESITA-6289, the deleted web guest app's lib/api/place-create.ts
// and lib/place-create.ts; MESITA-5180). Two Edge Functions carry the paid add:
//   consumer-place-create-get    {} → whether adding is paid, the price and
//                                the no-refunds line; { row_id[, cancel] } → one
//                                payment's status (it also moves it along).
//   consumer-place-create-start  opens Stripe Checkout for one Google place.
// Every amount is the server's; nothing here computes money.
//
// A MEMBER'S ON THE PHONE (MESITA-6842): the app has no guest mode, so it
// calls only the member doors. Paying with no account is the guest web's
// (consumer-place-create-anonymous-get and -start, MESITA-6761).

/** What adding a place costs. One thing is sold, the place (MESITA-7219). */
export type PlaceCreatePricing = {
  paid: boolean;
  price_cents: number;
  no_refund: unknown;
  /** MESITA-6466: false when referral codes do not apply to the add. */
  partnerCodes: boolean;
};

/** Admin › Pricing's prices (MESITA-6354): one per product, the same in
 *  every country (MESITA-6388, MESITA-6405), so no place is named. */
export async function getPlaceCreatePricing(signal?: AbortSignal): Promise<PlaceCreatePricing> {
  const answer = await callEdge(
    "consumer-place-create-get",
    {},
    z.object({
      paid: z.boolean(),
      price_cents: z.number().catch(0),
      no_refund: z.unknown().optional(),
      partner_codes: z.boolean().optional().catch(undefined),
    }),
    { signal },
  );
  return {
    paid: answer.paid,
    price_cents: answer.price_cents,
    no_refund: answer.no_refund ?? null,
    partnerCodes: answer.partner_codes !== false,
  };
}

/** "US$20": dollars, never a bare "$" (it reads as pesos). */
export function placeCreatePrice(amountCents: number): string {
  return moneyLabel(amountCents, "USD");
}

/** The start's answers, one shape each. Checkout only from `checkout`. */
export type StartAnswer =
  /** `building`: held, its first build still running (MESITA-6926). */
  | { kind: "exists"; placeId: string; building?: true }
  | { kind: "checkout"; url: string; rowId: string }
  | { kind: "free" }
  | { kind: "code"; status: PartnerCodeRefusal; message: PartnerSentence }
  | { kind: "refused"; code: string; error: string | null };

export async function startPlaceCreate(input: {
  googlePlaceId: string;
  name: string | null;
  returnUrl: string;
  partnerCode: string | null;
}): Promise<StartAnswer> {
  try {
    const res = await callEdge(
      "consumer-place-create-start",
      {
        google_place_id: input.googlePlaceId,
        ...(input.name?.trim() ? { name: input.name.trim() } : {}),
        return_url: input.returnUrl,
        ...(input.partnerCode ? { partner_code: input.partnerCode } : {}),
      },
      z.object({
        exists: z.boolean().optional(),
        place: z.object({ id: z.string(), building: z.boolean().nullish().catch(null) }).nullish(),
        url: z.string().optional(),
        row_id: z.string().optional(),
      }),
      { mutation: true },
    );
    return readStartAnswer(res);
  } catch (err) {
    if (!(err instanceof EdgeError)) return { kind: "refused", code: "network", error: null };
    if (err.code === "free_mode") return { kind: "free" };
    const m = err.body.message as Record<string, unknown> | undefined;
    const sentence = m && typeof m.en === "string" && typeof m.es === "string" ? { en: m.en, es: m.es } : null;
    const code = partnerStartRefusal(err.code, sentence);
    if (code) return { kind: "code", ...code };
    return { kind: "refused", code: err.code, error: err.kind === "refusal" ? err.message : null };
  }
}

/** Read a start answer: Checkout only for an https url with its row. Pure. */
export function readStartAnswer(res: { exists?: boolean; place?: { id: string; building?: boolean | null } | null; url?: string; row_id?: string }): StartAnswer {
  if (res.exists === true && res.place) return { kind: "exists", placeId: res.place.id, ...(res.place.building === true ? { building: true as const } : {}) };
  if (res.url && res.row_id) {
    try {
      if (new URL(res.url).protocol === "https:") return { kind: "checkout", url: res.url, rowId: res.row_id };
    } catch {
      // not a page: refused below
    }
  }
  return { kind: "refused", code: "invalid", error: null };
}

const REFUSED = new Set([
  "sign_in",
  "create_off",
  "verdict",
  "too_many_open",
  "slow_down",
  "create_quota_exceeded",
  "invalid",
  "stripe_unavailable",
  "network",
  "plans_off",
  "partner_code_unavailable",
  "partner_codes_off",
]);
const RETRYABLE = new Set(["invalid", "stripe_unavailable", "network", "slow_down", "partner_code_unavailable"]);

/** A refused start in the guest's words: its catalog key, or the verdict's
 *  own sentence; and whether a second tap may fix it. Pure. */
export function refusalWords(code: string, error: string | null): { key: string; said: string | null; retry: boolean } {
  return {
    key: `search.paid.refused.${REFUSED.has(code) ? code : "invalid"}`,
    said: code === "verdict" && error ? error : null,
    retry: RETRYABLE.has(code),
  };
}

// ── The return ──────────────────────────────────────────────────────────

export type PlaceCreateStatus = "open" | "paid" | "creating" | "created" | "refund_pending" | "refunded" | "expired" | "disputed" | "unknown";

export type PlaceCreatePayment = {
  status: PlaceCreateStatus;
  amount_cents: number;
  name: string | null;
  /** `building` while its first build runs (MESITA-6926): the screen waits. */
  place: { id: string; building?: true } | null;
};

/** One payment's status. `cancel`: Checkout's cancel return (or a closed
 *  sheet) ends an unfinished session first; a completed one moves to paid. */
export async function getPlaceCreate(rowId: string, opts: { cancel?: boolean } = {}): Promise<PlaceCreatePayment> {
  return callEdge(
    "consumer-place-create-get",
    { row_id: rowId, ...(opts.cancel ? { cancel: true } : {}) },
    z.object({
      status: oneOf("open", "paid", "creating", "created", "refund_pending", "refunded", "expired", "disputed"),
      amount_cents: z.number().catch(0),
      name: z.string().nullish().transform((v) => v ?? null),
      place: z
        .object({ id: z.string(), building: z.boolean().nullish().catch(null) })
        .nullish()
        .transform((v) => (v ? { id: v.id, ...(v.building === true ? { building: true as const } : {}) } : null)),
    }),
  );
}

/** Ask again every 2 s for up to 30 s. */
export const RETURN_POLL_MS = 2_000;
export const RETURN_POLL_FOR_MS = 30_000;
/** A made place builds for about two minutes (MESITA-6926): ask every 3 s,
 *  for up to 5 minutes, then say it will be on Mesita shortly. */
export const BUILD_POLL_MS = 3_000;
const BUILD_WAIT_MS = 5 * 60_000;

/** What the done screen shows. Its words are catalog keys with values. */
export type ReturnView =
  | { kind: "open"; placeId: string }
  | { kind: "poll" }
  /** Made, its first build still running (MESITA-6926). */
  | { kind: "building" }
  | { kind: "done"; tone: "ok" | "info" | "error"; title: string; line: string; values?: Record<string, string> };

const STILL_GOING = new Set(["open", "paid", "creating", "created"]);

/** The status a read answered, as the screen says it. Pure. */
export function placeCreateReturnView(payment: PlaceCreatePayment, opts: { elapsedMs: number; cancelled: boolean }): ReturnView {
  const name = payment.name?.trim() || "";
  if (payment.status === "created" && payment.place?.building) {
    if (opts.elapsedMs < BUILD_WAIT_MS) return { kind: "building" };
    return { kind: "done", tone: "ok", title: "search.return.addingTitle", line: name ? "search.return.addingLine" : "search.return.addingLineThis", values: { name } };
  }
  if (payment.status === "created" && payment.place) return { kind: "open", placeId: payment.place.id };
  if (payment.status === "refunded" || payment.status === "refund_pending") {
    return {
      kind: "done",
      tone: "error",
      title: "search.return.refundedTitle",
      line: name ? "search.return.refundedLine" : "search.return.refundedLineThis",
      values: { name, price: placeCreatePrice(payment.amount_cents) },
    };
  }
  if (payment.status === "expired" || (opts.cancelled && payment.status === "open")) {
    return { kind: "done", tone: "info", title: "search.return.notFinishedTitle", line: "search.return.notFinishedLine" };
  }
  if (payment.status === "disputed") {
    return { kind: "done", tone: "info", title: "search.return.reviewTitle", line: "search.return.reviewLine" };
  }
  if (STILL_GOING.has(payment.status) && opts.elapsedMs < RETURN_POLL_FOR_MS) return { kind: "poll" };
  return { kind: "done", tone: "ok", title: "search.return.addingTitle", line: name ? "search.return.addingLine" : "search.return.addingLineThis", values: { name } };
}

const TRANSIENT_4XX: ReadonlySet<number> = new Set([401, 408, 429]);

/** One failed status read (MESITA-6070/6232): the guest already paid, so a
 *  dropped connection or a 5xx asks again until 30 s, then says it is on its
 *  way; only a definite 4xx is `failed`. Pure. */
export function placeCreateReadFailureView(err: unknown, elapsedMs: number): "retry" | "failed" | ReturnView {
  if (err instanceof EdgeError && err.status !== null && err.status >= 400 && err.status < 500 && !TRANSIENT_4XX.has(err.status)) return "failed";
  if (elapsedMs < RETURN_POLL_FOR_MS) return "retry";
  return { kind: "done", tone: "ok", title: "search.return.addingTitle", line: "search.return.addingLineThis" };
}
