// A NEW PLACE COSTS A PRICE (MESITA-5180, Pato: "it costs one dollar to
// create or add new place"). Two Edge Functions carry the paid add:
//
//   consumer-web-get-place-create    `{}` → the price (for the buttons);
//                                    `{ row_id }` → one payment's status
//                                    (it also moves the payment along);
//                                    `{ row_id, cancel: true }` → ends an
//                                    unfinished Checkout.
//   consumer-web-start-place-create  opens Stripe Checkout for one Google
//                                    place, or says why not.
//
// Every amount comes from the server; nothing here computes money.

import type { SupabaseClient } from "@supabase/supabase-js";
import { EFError, invokeEF } from "./_invoke";

export const GET_PLACE_CREATE = "consumer-web-get-place-create";
export const START_PLACE_CREATE = "consumer-web-start-place-create";

/** What adding a place costs right now. `paid` false: adding is free. */
export type PlaceCreatePricing = {
  paid: boolean;
  price_cents: number;
  currency: "usd";
};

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
    const res = await invokeEF<PlaceCreatePricing>(client, GET_PLACE_CREATE, {});
    if (typeof res.paid !== "boolean") return null;
    if (!Number.isFinite(res.price_cents) || res.price_cents <= 0) return null;
    return { paid: res.paid, price_cents: res.price_cents, currency: "usd" };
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
  /** Refused: the server's code (or `network`) and its words, if any. */
  | { kind: "refused"; code: string; error: string | null };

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

/** Start paying for one new place. Never throws: every outcome is a kind. */
export async function apiStartPlaceCreate(
  client: SupabaseClient,
  input: { googlePlaceId: string; name?: string | null; returnUrl: string },
): Promise<StartPlaceCreateAnswer> {
  try {
    const res = await invokeEF<StartBody>(client, START_PLACE_CREATE, {
      google_place_id: input.googlePlaceId,
      ...(input.name?.trim() ? { name: input.name.trim() } : {}),
      return_url: input.returnUrl,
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
      return { kind: "refused", code, error: said };
    }
    return { kind: "refused", code: "network", error: null };
  }
}

/** The price a 402 from consumer-web-create-place names, else null. A 402
 *  means: this place is new and adding it costs this much. */
export function paymentRequiredCents(err: unknown): number | null {
  if (!(err instanceof EFError)) return null;
  if (err.status !== 402 && err.code !== "payment_required") return null;
  const cents = err.body?.price_cents;
  return typeof cents === "number" && Number.isFinite(cents) && cents > 0
    ? cents
    : null;
}
