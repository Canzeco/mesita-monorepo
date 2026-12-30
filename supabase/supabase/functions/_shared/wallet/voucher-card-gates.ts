// The pure rules of a saved-card or express voucher buy (MESITA-3552,
// MESITA-4384): the body's card gate, the replay's word for stored rows,
// Stripe's in-flight answers, 3-D Secure, the charged card. Split from
// voucher-card.ts (MESITA-7043).

import { SPECIAL_PRICE_OF, SPECIAL_VOUCHER_KEYS } from "./money-state.ts";
import { isPaymentMethodId } from "../bills/tab-card.ts";
import { StripeError } from "../integrations/stripe/stripe.ts";
import { storedStatus } from "./voucher-purchase.ts";

/** MESITA-5906: the card a resumed purchase is charged on, as the guest
 *  reads it (the brand and the last four digits). A twin opened with one
 *  saved card and resumed by a tap with another is still charged on the
 *  first: the answer names it. */
export type ChargedCard = { brand: string; last4: string };

/** Pure: the card a PaymentIntent read with `expand: ["payment_method"]`
 *  charges, or null (not expanded, not a card, or no digits). */
export function chargedCardOf(pi: Record<string, unknown> | null | undefined): ChargedCard | null {
  const pm = pi?.payment_method;
  if (!pm || typeof pm !== "object") return null;
  const card = (pm as { card?: unknown }).card;
  if (!card || typeof card !== "object") return null;
  const { brand, last4 } = card as { brand?: unknown; last4?: unknown };
  if (typeof last4 !== "string" || !/^\d{4}$/.test(last4)) return null;
  return { brand: typeof brand === "string" && brand ? brand : "card", last4 };
}

/** The express/card choice of a buy body (MESITA-4384): exactly one of
 *  `express: true` and `card_pm_id`. Pure. */
export function expressBodyGate(body: Record<string, unknown>): { ok: true; express: boolean } | { ok: false; status: 400; code: "bad_body"; field: "express"; error: string } {
  const hasCard = body.card_pm_id !== undefined && body.card_pm_id !== null && body.card_pm_id !== "";
  const express = body.express === true;
  if (body.express !== undefined && body.express !== null && body.express !== true && body.express !== false) {
    return { ok: false, status: 400, code: "bad_body", field: "express", error: "express must be true or absent" };
  }
  if (express && hasCard) return { ok: false, status: 400, code: "bad_body", field: "express", error: "Send express or card_pm_id, not both" };
  return { ok: true, express };
}

/** The card gate of a voucher buy (MESITA-4065: no Stripe page, a saved card
 *  is required). Runs after the body shape and before any place, voucher or
 *  row work, so a refusal writes nothing. An old bundle's `return_url` is
 *  ignored; a malformed card id reads as a card that is not the guest's. */
export function voucherBuyGate(
  body: Record<string, unknown>,
): { ok: true; cardPmId: string } | { ok: false; status: 404 | 409; code: "card_required" | "card_not_found"; error: string } {
  const pm = body.card_pm_id;
  if (pm === undefined || pm === null || pm === "") {
    return { ok: false, status: 409, code: "card_required", error: "Add a card to buy credit." };
  }
  if (!isPaymentMethodId(pm)) {
    return { ok: false, status: 404, code: "card_not_found", error: "That card is not saved on your account" };
  }
  return { ok: true, cardPmId: pm };
}

/** The twin request is still talking to Stripe under the same key (409
 *  idempotency_key_in_use), or it already ran under that key with another
 *  body (400 idempotency_error, MESITA-5608: the fee switch moved between
 *  the two tries). Either way the purchase's PaymentIntent is the twin's:
 *  the caller answers in_progress and releases nothing.
 *
 *  EVERY 400 idempotency_error reads as in progress, whatever differs in
 *  the body (the fee, or any other drift between two tries of one tap); the
 *  caller logs it as `key_mismatch` (MESITA-5838). Pure: no log here. */
export function inFlight(err: unknown): "key_in_use" | "key_mismatch" | null {
  if (!(err instanceof StripeError)) return null;
  if (err.code === "idempotency_key_in_use" || err.httpStatus === 409) return "key_in_use";
  return err.type === "idempotency_error" ? "key_mismatch" : null;
}

/** The same tap again, read from the stored rows alone, before Stripe
 *  (MESITA-5629). One vocabulary: each row is read by voucher-purchase.ts's
 *  storedStatus, the poll's own rule. `processing`: a row is under review
 *  and was never paid (`needs_review`, `paid_at` null), so the purchase is
 *  not bought and the screen waits; `paid`: every row was paid (paid,
 *  refunded, partly refunded, or flagged after it was paid); null: Stripe
 *  or the lead's status decides. Pure. */
export function replayStatus(rows: ReadonlyArray<{ status: string; paid_at?: string | null }>): "paid" | "processing" | null {
  const read = rows.map(storedStatus);
  if (read.includes("processing")) return "processing";
  return read.every((s) => s === "paid") ? "paid" : null;
}

/** The keys that sell at Big's price: Big itself and, MESITA-7718, the
 *  Special voucher of that size. */
const BIG_PRICED: ReadonlySet<string> = new Set<string>([
  "voucher_5000",
  ...SPECIAL_VOUCHER_KEYS.filter((k) => SPECIAL_PRICE_OF[k] === "voucher_5000"),
]);

/** MESITA-5134: a basket with a Big (voucher_5000, MX$2,000) asks the card's bank for
 *  3-D Secure, so a fraud chargeback on an authenticated payment moves to
 *  the bank; the web finishes the challenge through the requires_action
 *  path.
 *  MESITA-8092: so does a basket whose total reaches Big's price, whatever
 *  it holds: five Small and five Medium charge MX$3,500, more than a Big.
 *  `charge` is the basket's total and Big's price, both in the ledger's
 *  hundredths of the same currency; absent, only the keys decide. Any other
 *  basket asks nothing extra. Pure. */
export function threeDSecureFor(
  units: readonly (string | null)[],
  charge?: { totalCents: number; bigPriceCents: number | null | undefined } | null,
): { payment_method_options?: { card: { request_three_d_secure: "any" } } } {
  if (units.some((u) => u !== null && BIG_PRICED.has(u))) return THREE_D_SECURE_ANY;
  const big = charge?.bigPriceCents;
  if (charge && typeof big === "number" && big > 0 && charge.totalCents >= big) return THREE_D_SECURE_ANY;
  return {};
}
/** The PaymentIntent parameter that asks the card's bank for 3-D Secure. */
export const THREE_D_SECURE_ANY: { payment_method_options: { card: { request_three_d_secure: "any" } } } = {
  payment_method_options: { card: { request_three_d_secure: "any" } },
};
/** MESITA-8078: where a purchase was started. Absent (null on the row) is
 *  the phone app; "web" is a browser, with no page left (MESITA-8195). Stored
 *  on wallet_purchases.channel, lead and followers alike. It is not `origin`,
 *  which says the buy came from the Pay Bill offer. */
export type PurchaseChannel = "web";
/** The one voucher the web sells (Small). */
export const WEB_VOUCHER = "voucher_200";
/** A declined card may be tried again on the same web purchase this many
 *  times; at the next read the purchase is cancelled (voucher-card-steps.ts). */
export const WEB_MAX_DECLINES = 3;
/** MESITA-8078, THE WEB BUY'S BODY. `channel` is "web" or absent; any other
 *  value is refused, so a typo never buys as the phone does. A web buy types
 *  its card into Stripe's own form in the browser: it carries no saved card,
 *  no express pay and no Pay Bill origin, and it sells Small alone. Each is
 *  refused by name rather than ignored, so the door never charges a saved
 *  card or opens a wallet sheet for a body that said web. Pure. */
export function channelGate(
  body: Record<string, unknown>,
  vouchers: readonly string[],
): { ok: true; channel: PurchaseChannel | null } | { ok: false; status: 400; code: "bad_body"; field: "channel" | "express" | "card_pm_id" | "origin" | "items"; error: string } {
  const c = body.channel;
  if (c === undefined || c === null) return { ok: true, channel: null };
  const no = (field: "channel" | "express" | "card_pm_id" | "origin" | "items", error: string) => ({ ok: false as const, status: 400 as const, code: "bad_body" as const, field, error });
  if (c !== "web") return no("channel", "channel must be web or absent");
  const sent = (v: unknown) => v !== undefined && v !== null;
  if (sent(body.express)) return no("express", "A web purchase does not send express");
  if (sent(body.card_pm_id)) return no("card_pm_id", "A web purchase does not send a saved card");
  if (sent(body.origin)) return no("origin", "A web purchase does not send origin");
  if (vouchers.some((v) => v !== WEB_VOUCHER)) return no("items", "Only the Small voucher is sold on the web");
  return { ok: true, channel: "web" };
}
/** MESITA-8140, THE APP IN A BROWSER (app.mesita.ai): it buys as the phone
 *  does, with a saved card, and says `browser: true` so the bank is always
 *  asked for 3-D Secure. Any other value is refused, so a typo never buys
 *  without the ask; so is one beside `channel` or `express`, whose card the
 *  browser confirms itself. Pure. */
export function browserGate(body: Record<string, unknown>): { ok: true; browser: boolean } | { ok: false; error: string } {
  const b = body.browser;
  if (b === undefined || b === null) return { ok: true, browser: false };
  if (b !== true) return { ok: false, error: "browser must be true or absent" };
  const sent = (v: unknown) => v !== undefined && v !== null;
  if (sent(body.channel) || sent(body.express)) return { ok: false, error: "browser goes with a saved card" };
  return { ok: true, browser: true };
}
