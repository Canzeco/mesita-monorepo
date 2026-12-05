// A NEW PLACE COSTS A PRICE (MESITA-5180, Pato: "it costs one dollar to
// create or add new place"). Two Edge Functions carry the paid add:
//
//   consumer-place-create-get    `{}` → the price (for the buttons), the
//                                    no-refunds line, and with plans on the
//                                    three products (MESITA-5712);
//                                    `{ row_id }` → one payment's status
//                                    (it also moves the payment along);
//                                    `{ row_id, cancel: true }` → ends an
//                                    unfinished Checkout.
//   consumer-place-create-start  opens Stripe Checkout for one Google
//                                    place, or says why not.
//
// Every amount comes from the server; nothing here computes money (a
// partner code's discounted total is lib/api/partner-code.ts's).

import type { SupabaseClient } from "@supabase/supabase-js";
import { EFError, invokeEF } from "./_invoke";
import { partnerSentenceOf, type PartnerSentence } from "./partner-code";

export const GET_PLACE_CREATE = "consumer-place-create-get";
export const START_PLACE_CREATE = "consumer-place-create-start";

/** 0 the place only · 1 + a year of Premier Pro · 2 + a year of Premier Max
 *  (MESITA-5712). */
export type PlaceCreatePlan = 0 | 1 | 2;

/** One product the add-a-place checkout sells: the server's parts and total. */
export type PlaceCreateOption = {
  plan: PlaceCreatePlan;
  place_cents: number;
  plan_cents: number;
  total_cents: number;
  currency: "usd";
  recommended: boolean;
};

/** What adding a place costs right now. `paid` false: adding is free.
 *  `options`: the three products, cheapest first, only while the server
 *  sells them (genesis_premier_plans on); null keeps the one-price card.
 *  `no_refund`: the configured line, `{ en, es }` (MESITA-5670); read it with
 *  placeNoRefund. */
export type PlaceCreatePricing = {
  paid: boolean;
  price_cents: number;
  currency: "usd";
  options: PlaceCreateOption[] | null;
  no_refund: unknown;
};

const PLANS: readonly PlaceCreatePlan[] = [0, 1, 2];
const cents = (v: unknown): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0;

/** The read's `options`, or null. Exactly the three plans, once each, every
 *  total a positive whole number of cents equal to its parts: anything else
 *  is not trusted and the card stays the one-price card. Sorted by plan. */
export function readPlaceCreateOptions(raw: unknown): PlaceCreateOption[] | null {
  if (!Array.isArray(raw) || raw.length !== PLANS.length) return null;
  const out: PlaceCreateOption[] = [];
  for (const o of raw) {
    if (!o || typeof o !== "object") return null;
    const r = o as Record<string, unknown>;
    const plan = r.plan;
    if (plan !== 0 && plan !== 1 && plan !== 2) return null;
    if (!cents(r.place_cents) || !cents(r.plan_cents) || !cents(r.total_cents)) return null;
    if (r.total_cents <= 0 || r.total_cents !== r.place_cents + r.plan_cents) return null;
    if (r.currency !== "usd") return null;
    out.push({
      plan,
      place_cents: r.place_cents,
      plan_cents: r.plan_cents,
      total_cents: r.total_cents,
      currency: "usd",
      recommended: r.recommended === true,
    });
  }
  out.sort((a, b) => a.plan - b.plan);
  if (out.some((o, i) => o.plan !== PLANS[i])) return null;
  return out;
}

export type PlaceCreateStatus =
  | "open"
  | "paid"
  | "creating"
  | "created"
  | "refund_pending"
  | "refunded"
  | "expired"
  | "disputed";

/** One payment for one new place, as the server holds it. */
export type PlaceCreatePayment = {
  status: PlaceCreateStatus;
  amount_cents: number;
  currency: "usd";
  name: string | null;
  place: { id: string; slug: string } | null;
};

/** The price, or null when it can't be read (the caller keeps today's free
 *  flow; a create that needs paying answers 402 and turns paid itself). */
export async function apiGetPlaceCreatePricing(
  client: SupabaseClient,
): Promise<PlaceCreatePricing | null> {
  try {
    const res = await invokeEF<{
      paid?: unknown;
      price_cents?: unknown;
      options?: unknown;
      no_refund?: unknown;
    }>(client, GET_PLACE_CREATE, {});
    if (typeof res.paid !== "boolean") return null;
    const price = res.price_cents;
    if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return null;
    return {
      paid: res.paid,
      price_cents: price,
      currency: "usd",
      options: res.paid ? readPlaceCreateOptions(res.options) : null,
      no_refund: res.no_refund ?? null,
    };
  } catch {
    return null;
  }
}

/** One payment's status. `cancel` ends an unfinished Checkout first (a
 *  completed one is kept: the server moves it to paid). */
export async function apiGetPlaceCreate(
  client: SupabaseClient,
  rowId: string,
  opts: { cancel?: boolean } = {},
): Promise<PlaceCreatePayment> {
  return invokeEF<PlaceCreatePayment>(
    client,
    GET_PLACE_CREATE,
    { row_id: rowId, ...(opts.cancel ? { cancel: true } : {}) },
    "Couldn't read this payment right now.",
  );
}

/** The start's answers, one shape each (contract: MESITA-5180). */
export type StartPlaceCreateAnswer =
  /** Already on Mesita: open it, nothing to pay. */
  | { kind: "exists"; place: { id: string; slug: string } }
  /** Go to Stripe Checkout. */
  | { kind: "checkout"; url: string; rowId: string; amountCents: number }
  /** Charging is off: the old free create. */
  | { kind: "free" }
  /** Refused: the server's code (or `network`) and its words, if any.
   *  `message`: the sentence in both languages a refused partner code
   *  carries (not_found · expired · own_code, MESITA-5752). */
  | { kind: "refused"; code: string; error: string | null; message?: PartnerSentence };

type StartBody = {
  exists?: boolean;
  place?: { id?: unknown; slug?: unknown } | null;
  url?: unknown;
  row_id?: unknown;
  amount_cents?: unknown;
};

/** Read a start answer. Checkout only for an https url with its row. */
export function readStartAnswer(res: StartBody): StartPlaceCreateAnswer {
  if (res.exists === true && res.place && typeof res.place.id === "string") {
    const slug = typeof res.place.slug === "string" ? res.place.slug : "";
    return { kind: "exists", place: { id: res.place.id, slug } };
  }
  if (typeof res.url === "string" && typeof res.row_id === "string") {
    let https = false;
    try {
      https = new URL(res.url).protocol === "https:";
    } catch {
      https = false;
    }
    if (https) {
      return {
        kind: "checkout",
        url: res.url,
        rowId: res.row_id,
        amountCents: typeof res.amount_cents === "number" ? res.amount_cents : 0,
      };
    }
  }
  return { kind: "refused", code: "invalid", error: null };
}

/** Start paying for one new place. Never throws: every outcome is a kind.
 *  `plan` is the picked product (MESITA-5712); left out, the server sells
 *  the place only. `partnerCode`: a code the check answered ok
 *  (MESITA-5761); the server checks it again and takes its discount. The
 *  server prices it; no amount is ever sent. */
export async function apiStartPlaceCreate(
  client: SupabaseClient,
  input: {
    googlePlaceId: string;
    name?: string | null;
    returnUrl: string;
    plan?: PlaceCreatePlan;
    partnerCode?: string | null;
  },
): Promise<StartPlaceCreateAnswer> {
  try {
    const res = await invokeEF<StartBody>(client, START_PLACE_CREATE, {
      google_place_id: input.googlePlaceId,
      ...(input.name?.trim() ? { name: input.name.trim() } : {}),
      return_url: input.returnUrl,
      ...(input.plan !== undefined ? { plan: input.plan } : {}),
      ...(input.partnerCode ? { partner_code: input.partnerCode } : {}),
    });
    return readStartAnswer(res);
  } catch (err) {
    if (err instanceof EFError) {
      if (err.code === "free_mode") return { kind: "free" };
      // invokeEF's own sign-in gate answers sign_in_required.
      const code =
        err.code === "sign_in_required" ? "sign_in" : (err.code ?? "network");
      const said =
        err.body && typeof err.body.error === "string" ? err.body.error : null;
      const message = partnerSentenceOf(err.body);
      return message
        ? { kind: "refused", code, error: said, message }
        : { kind: "refused", code, error: said };
    }
    return { kind: "refused", code: "network", error: null };
  }
}

/** The price a 402 from consumer-place-create names, else null. A 402
 *  means: this place is new and adding it costs this much. */
export function paymentRequiredCents(err: unknown): number | null {
  if (!(err instanceof EFError)) return null;
  if (err.status !== 402 && err.code !== "payment_required") return null;
  const cents = err.body?.price_cents;
  return typeof cents === "number" && Number.isFinite(cents) && cents > 0
    ? cents
    : null;
}
