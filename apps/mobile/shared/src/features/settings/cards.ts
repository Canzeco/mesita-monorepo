import { z } from "zod";
import { cardExpired } from "@/lib/card";
import { callEdge } from "@/lib/edge";
import { readSavedCards } from "@/lib/saved-cards";

export type SavedCard = { id: string; brand: string; last4: string; exp: string; expired: boolean };

/** The guest's default way to pay (consumers.pay_method, MESITA-4502/4526):
 *  the web's PayMethod. Null: never chosen, which reads as the saved card. */
export type PayMethod = "card" | "apple_pay" | "google_pay";

function payMethodOf(value: unknown): PayMethod | null {
  return value === "card" || value === "apple_pay" || value === "google_pay" ? value : null;
}

/** How many cards a guest may save (the deleted web guest app's MAX_SAVED_CARDS, MESITA-4590);
 *  the too_many refusal line reads it as {{max}} (MESITA-5999). */
export const MAX_SAVED_CARDS = 3;

export function listCards(signal?: AbortSignal): Promise<{ cards: SavedCard[]; testMode: boolean; payMethod: PayMethod | null }> {
  return readSavedCards(signal).then((answer) => ({
    testMode: answer.test_mode,
    payMethod: payMethodOf(answer.pay_method),
    cards: answer.cards.map((card) => ({
      id: card.id,
      brand: card.brand,
      last4: card.last4,
      exp: card.exp_month && card.exp_year ? `${String(card.exp_month).padStart(2, "0")}/${String(card.exp_year % 100).padStart(2, "0")}` : "",
      expired: cardExpired(card),
    })),
  }));
}

export function removeCard(id: string): Promise<void> {
  return callEdge("consumer-card-remove", { payment_method_id: id }, z.object({}).passthrough(), { mutation: true }).then(
    () => undefined,
  );
}

/** Save the default way to pay (consumer-pay-method-set, MESITA-4502). */
export function setPayMethod(payMethod: PayMethod): Promise<void> {
  return callEdge("consumer-pay-method-set", { pay_method: payMethod }, z.object({}).passthrough(), { mutation: true }).then(
    () => undefined,
  );
}

/** A SetupIntent for one new card (the deleted web guest app's apiStartCardSetup, MESITA-4065):
 *  the add-card screen confirms it in Stripe's card sheet. Refusals
 *  arrive as EdgeError with a code from CARD_REFUSAL (too_many, setup_failed,
 *  payments_unavailable, update_app). */
export function startCardSetup(): Promise<{ clientSecret: string; publishableKey: string; testMode: boolean }> {
  return callEdge(
    "consumer-card-add",
    {},
    z.object({
      client_secret: z.string(),
      publishable_key: z.string(),
      setup_intent_id: z.string().catch(""),
      test_mode: z.boolean().catch(false),
    }),
    { mutation: true },
  ).then((answer) => ({ clientSecret: answer.client_secret, publishableKey: answer.publishable_key, testMode: answer.test_mode }));
}

/** The server's refusal line for a failed add-card or set-default call, the
 *  deleted web guest app's CARD_REFUSAL (lib/api/cards.ts). */
// Catalog keys (MESITA-5833); the screen reads them with t().
export const CARD_REFUSAL: Record<string, string> = {
  sign_in: "me.methods.refusal.sign_in",
  too_many: "me.methods.refusal.too_many",
  not_found: "me.methods.refusal.not_found",
  setup_failed: "me.methods.refusal.setup_failed",
  payments_unavailable: "me.methods.refusal.payments_unavailable",
  update_app: "me.methods.refusal.update_app",
  remove_failed: "me.methods.removeFailed",
};
