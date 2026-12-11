// THE CARD CHECK AT SEND (MESITA-6760; Pato, 2026-12-11): a bid is charged
// later, when a place accepts and the guest is gone, so the saved card is
// checked with its bank while the guest is still here. A SetupIntent on the
// guest's platform customer, confirmed at once: MX$0, no hold, no charge. It
// proves the card works now, never that the money will be there later.
//
// The answers:
//   ok               the bank said yes: the bid may go out
//   requires_action  the bank asks the guest to confirm (3-D Secure): the app
//                    runs it with client_secret and sends the same bid again
//   declined         the bank refused the card: no bid is sent
//
// One check per bid request and card (the idempotency key), so a retry never
// asks the bank twice. Stripe replays that first answer as it was, so a check
// that asked the guest to confirm is read again for where it stands now: the
// app never tells the server the result. Anything that is not the card's fault
// (Stripe down, a bad key) throws: it is never shown as a decline.

import { type StripeCall, StripeError } from "../integrations/stripe/stripe.ts";

export type CardCheck =
  | { status: "ok" }
  | { status: "requires_action"; client_secret: string }
  | { status: "declined"; code: string };

/** Check one saved card, already proven to be the guest's (ownCard). */
export async function checkCard(
  stripe: StripeCall,
  args: { customer: string; paymentMethod: string; consumerId: string; requestId: string },
): Promise<CardCheck> {
  let si: Record<string, unknown>;
  try {
    si = await stripe("POST", "setup_intents", {
      customer: args.customer,
      payment_method: args.paymentMethod,
      payment_method_types: ["card"],
      // The charge that follows runs without the guest.
      usage: "off_session",
      confirm: true,
      use_stripe_sdk: true,
      metadata: { mesita_kind: "bid_card_check", consumer_id: args.consumerId, request_id: args.requestId },
    }, { idempotencyKey: `bid-card-check:${args.requestId}:${args.paymentMethod}` });
  } catch (err) {
    if (err instanceof StripeError && err.type === "card_error") return { status: "declined", code: err.code || "declined" };
    throw err;
  }
  if (si.status !== "succeeded" && typeof si.id === "string") {
    si = await stripe("GET", `setup_intents/${encodeURIComponent(si.id)}`);
  }
  if (si.status === "succeeded") return { status: "ok" };
  if (si.status === "requires_action" && typeof si.client_secret === "string") {
    return { status: "requires_action", client_secret: si.client_secret };
  }
  const last = (si.last_setup_error ?? {}) as { code?: string };
  return { status: "declined", code: last.code ?? String(si.status ?? "unknown") };
}
