import { z } from "zod";
import { catalogMap } from "@/lib/i18n/catalog-map";
import type { MoneyCode } from "@/generated/shared/money-codes";
import { cardExpired } from "@/lib/card";
import { callEdge } from "@/lib/edge";
import { readSavedCards } from "@/lib/saved-cards";
import { defaultCardId, readLastCard } from "./last-card";
import { type PayCheck, payCheckFrom } from "./pay-truth";

// ── Prepay inside Pay Bill (MESITA-5145) ─────────────────────────────────────

export type PrepayStatus = "processing" | "requires_action" | "paid" | "failed" | "expired" | "unknown";

export const cardStepSchema = z.object({
  status: z.string().catch("processing"),
  payment_intent_id: z.string().catch(""),
  client_secret: z.string().nullish().catch(null),
  stripe_account: z.string().nullish().catch(null),
  publishable_key: z.string().nullish().catch(null),
});
export type PrepayCardStep = z.infer<typeof cardStepSchema>;

type VoucherBuy = {
  placeId: string;
  requestId: string;
  cardId: string;
  voucher: string;
  /** How many of it, 1 to 5, in one charge (MESITA-7238); one when left out. */
  qty?: number;
  /** One unit's price and credit: the server multiplies. */
  priceCents: number;
  creditCents: number;
};

/** Buys 1 to 5 of a voucher with a saved card. The same request id never charges
 *  twice (consumer-voucher-buy). `origin` "pay_bill" marks the bill's
 *  offer; the Offers page sends none (MESITA-5430). */
/** MESITA-5906: the card a resumed purchase is charged on. */
export type ChargedCard = { brand: string; last4: string };

export function buyVoucher(
  args: VoucherBuy & { origin?: "pay_bill" },
): Promise<VoucherBuyAnswer> {
  const body: Record<string, unknown> = {
    place_id: args.placeId,
    request_id: args.requestId,
    card_pm_id: args.cardId,
    items: [{ voucher: args.voucher, qty: args.qty ?? 1, expected_cents: { price_cents: args.priceCents, credit_cents: args.creditCents } }],
  };
  if (args.origin) body.origin = args.origin;
  return sendVoucherBuy(body);
}

/** Asks again about a card buy already sent (MESITA-7727): the same request
 *  id and card, and NO price on the line. The server answers a request id
 *  that has a purchase from that purchase, before every gate; one that has
 *  none is refused (a line with no price is never sold: price_changed, or an
 *  earlier gate) before any row or charge. So this never opens a purchase. */
export function replayVoucherBuy(args: Pick<VoucherBuy, "placeId" | "requestId" | "cardId" | "voucher" | "qty">): Promise<VoucherBuyAnswer> {
  return sendVoucherBuy({
    place_id: args.placeId,
    request_id: args.requestId,
    card_pm_id: args.cardId,
    // The purchase's own basket: the server refuses another under its id.
    items: [{ voucher: args.voucher, qty: args.qty ?? 1 }],
  });
}

/** `resumed` (MESITA-7791): the purchase is a twin's, kept under another
 *  request id, whether or not it had its PaymentIntent: the request id this
 *  phone sent has no purchase and can never finish it. False from an older
 *  server, which says so only through `earlier`. */
type VoucherBuyAnswer = { purchaseId: string; card: PrepayCardStep; earlier: boolean; resumed: boolean; chargedCard: ChargedCard | null };

function sendVoucherBuy(body: Record<string, unknown>): Promise<VoucherBuyAnswer> {
  // `earlier` (MESITA-5848): the server resumed the guest's open purchase of
  // this voucher instead of opening a second one; `charged_card`
  // (MESITA-5906): the card that purchase charges, which may not be this one.
  return callEdge(
    "consumer-voucher-buy",
    body,
    z.object({
      purchase_id: z.string(),
      card: cardStepSchema,
      earlier: z.boolean().catch(false),
      resumed: z.boolean().optional().catch(false),
      charged_card: z.object({ brand: z.string(), last4: z.string().regex(/^\d{4}$/) }).nullable().optional().catch(null),
    }),
    { mutation: true },
  ).then((answer) => ({ purchaseId: answer.purchase_id, card: answer.card, earlier: answer.earlier, resumed: answer.resumed === true || answer.earlier, chargedCard: answer.charged_card ?? null }));
}

/** Buys one voucher from the bill's Payment step. */
export function buyBillPrepay(args: VoucherBuy): Promise<VoucherBuyAnswer> {
  return buyVoucher({ ...args, origin: "pay_bill" });
}

// ── Apple Pay / Google Pay (MESITA-5842, the web's MESITA-4384) ─────────────
// consumer-express-pay-setup says whether the wallet may be offered for this
// voucher (the buy's gates, the Admin › Offers switch); consumer-voucher-buy
// with `express: true` opens ONE PaymentIntent on the place's account for the
// server's amount, and the same body again (same request id) settles it.

export type Wallet = "apple_pay" | "google_pay";

export type ExpressSetup =
  | { available: true; wallets: Wallet[]; country: string; currency: string; label: string }
  | { available: false; code: string };

export function expressSetup(args: { placeId: string; voucher: string; qty: number }, signal?: AbortSignal): Promise<ExpressSetup> {
  return callEdge(
    "consumer-express-pay-setup",
    // `native`: the phone's own wallet sheet needs no web payment method
    // domain, so the server skips that check (MESITA-5929).
    { place_id: args.placeId, items: [{ voucher: args.voucher, qty: args.qty }], native: true },
    z.object({
      available: z.boolean().catch(false),
      code: z.string().nullish().catch(null),
      wallets: z.array(z.string()).catch([]),
      country: z.string().catch("MX"),
      currency: z.string().catch("mxn"),
      label: z.string().catch("Mesita"),
    }),
    { signal },
  ).then((r): ExpressSetup =>
    r.available
      ? {
          available: true,
          wallets: r.wallets.filter((w): w is Wallet => w === "apple_pay" || w === "google_pay"),
          country: r.country,
          currency: r.currency,
          label: r.label,
        }
      : { available: false, code: r.code ?? "disabled" },
  );
}

const expressStepSchema = z.object({
  status: z.string().catch("processing"),
  payment_intent_id: z.string().catch(""),
  client_secret: z.string().nullish().catch(null),
  stripe_account: z.string().nullish().catch(null),
  publishable_key: z.string().nullish().catch(null),
  /** Stripe's units: the PaymentIntent's own amount. */
  amount_cents: z.number().nullish().catch(null),
  error: z.string().nullish().catch(null),
});
export type ExpressStep = z.infer<typeof expressStepSchema>;

/** Opens a wallet purchase of 1 to 5 of a voucher, or (the same request id again)
 *  reads where it stands. The amount is the server's, never the screen's. */
export function buyVoucherExpress(args: {
  placeId: string;
  requestId: string;
  voucher: string;
  qty: number;
  priceCents: number;
  creditCents: number;
}): Promise<{ purchaseId: string; step: ExpressStep; earlier: boolean }> {
  return callEdge(
    "consumer-voucher-buy",
    {
      place_id: args.placeId,
      request_id: args.requestId,
      express: true,
      items: [{ voucher: args.voucher, qty: args.qty, expected_cents: { price_cents: args.priceCents, credit_cents: args.creditCents } }],
    },
    z.object({ purchase_id: z.string(), express: expressStepSchema, earlier: z.boolean().catch(false) }),
    { mutation: true },
  ).then((r) => ({ purchaseId: r.purchase_id, step: r.express, earlier: r.earlier }));
}

export type PayCard = { id: string; brand: string; last4: string };

/** The card a purchase uses: the default card Payment methods shows (the
 *  phone's last pick), else the one in use, else the first unexpired. */
export async function payCard(signal?: AbortSignal): Promise<PayCard | null> {
  const remembered = await readLastCard();
  return readSavedCards(signal).then((answer) => {
    const live = answer.cards.filter((card) => !cardExpired(card));
    const id = defaultCardId(live, remembered);
    const card = live.find((c) => c.id === id);
    return card ? { id: card.id, brand: card.brand, last4: card.last4 } : null;
  });
}

/** The card and wallet steps' own codes: Stripe's side of a buy, never in
 *  MONEY_CODES. */
type CardStepCode =
  | "card_not_found"
  | "card_declined"
  | "card_needs_auth"
  | "card_failed"
  | "stripe_unreachable"
  | "disabled"
  | "payments_unavailable"
  | "wallet_declined"
  | "failed";

/** The deleted web guest app's BUY_REFUSAL: what a refused buy says. Its codes are the
 *  generated MONEY_CODES' (or a card step's), so a code the server stopped
 *  sending fails to compile here. */
const BUY_REFUSAL_KEYS: Partial<Record<MoneyCode | CardStepCode, string>> = {
  no_account: "pay.buyRefusal.no_account",
  currency_mismatch: "pay.buyRefusal.currency_mismatch",
  paused: "pay.buyRefusal.paused",
  not_available: "pay.buyRefusal.not_available",
  not_yet: "pay.buyRefusal.not_yet",
  needs_card_payments: "pay.buyRefusal.needs_card_payments",
  price_changed: "pay.buyRefusal.price_changed",
  needs_instagram: "pay.buyRefusal.needs_instagram",
  voucher_retired: "pay.buyRefusal.voucher_retired",
  below_minimum: "pay.buyRefusal.below_minimum",
  place_cap: "pay.buyRefusal.place_cap",
  guest_cap: "pay.buyRefusal.guest_cap",
  // MESITA-5760: the guest's voucher purchases today reached the limit (the
  // buy screen says it in the guest's language: pay.dailyLimit).
  daily_limit: "pay.buyRefusal.daily_limit",
  in_progress: "pay.buyRefusal.in_progress",
  card_required: "pay.buyRefusal.card_required",
  card_not_found: "pay.buyRefusal.card_not_found",
  card_declined: "pay.buyRefusal.card_declined",
  card_needs_auth: "pay.buyRefusal.card_needs_auth",
  card_failed: "pay.buyRefusal.card_failed",
  stripe_unreachable: "pay.buyRefusal.stripe_unreachable",
  closed: "pay.buyRefusal.closed",
  // MESITA-7727: a Special voucher's own refusals. Each lists the place's
  // Special vouchers again (special-buy.ts); none falls to `failed`.
  special_sold_out: "pay.buyRefusal.special_sold_out",
  special_unavailable: "pay.buyRefusal.special_unavailable",
  special_off: "pay.buyRefusal.special_off",
  special_alone: "pay.buyRefusal.special_alone",
  // MESITA-5842: the wallet path's own refusals.
  disabled: "pay.buyRefusal.walletOff",
  payments_unavailable: "pay.buyRefusal.payments_unavailable",
  wallet_declined: "pay.buyRefusal.wallet_declined",
  failed: "pay.buyRefusal.failed",
};
export const BUY_REFUSAL: Record<string, string> = catalogMap(BUY_REFUSAL_KEYS as Record<string, string>);

/** Where a Prepay stands (consumer-voucher-purchase-get, read-only).
 *  `special: true` (MESITA-7727): without it the server answers 404 for a
 *  Special voucher's purchase; with it, any other purchase reads as before. */
export function readPrepayStatus(purchaseId: string, signal?: AbortSignal): Promise<PrepayStatus> {
  return callEdge(
    "consumer-voucher-purchase-get",
    { purchase_id: purchaseId, special: true },
    z.object({ status: z.enum(["processing", "requires_action", "paid", "failed", "expired"]).catch("unknown" as never) }),
    { signal },
  ).then((answer) => answer.status as PrepayStatus);
}

/** CHECK MY PAYMENT (MESITA-7728): what is true about one purchase's money,
 *  the server's answer. `check: true` makes the read write nothing. Works
 *  with Payments on or off. A failed read throws; the caller draws unknown. */
export function checkPayment(purchaseId: string, signal?: AbortSignal): Promise<PayCheck> {
  return callEdge("consumer-voucher-purchase-get", { purchase_id: purchaseId, special: true, check: true }, z.object({}).passthrough(), { signal }).then(payCheckFrom);
}

/** Cancels a Prepay still processing; "credited" when it had just gone through. */
export function cancelPrepay(purchaseId: string): Promise<"cancelled" | "credited"> {
  return callEdge(
    "consumer-voucher-cancel",
    { purchase_id: purchaseId },
    z.object({ result: z.enum(["cancelled", "credited"]) }),
    { mutation: true },
  ).then((answer) => answer.result);
}

/** The bill offer's two events (consumer-event-track's allowlist). Never
 *  blocks the screen. */
export function trackBillOffer(event: "pay_bill_offer_shown" | "pay_bill_offer_dismissed", payload: { place_id: string; voucher: string; bill_id: string }): void {
  void callEdge("consumer-event-track", { event, payload }, z.object({}).passthrough(), {}).catch(() => undefined);
}
