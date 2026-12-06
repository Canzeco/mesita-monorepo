// Saved cards (MESITA-3523): the guest's cards on Mesita's Stripe account,
// listed on the Wallet's Money rail. Add is the app's own card sheet with
// Stripe's Payment Element inside (MESITA-4065: no Stripe page; Mesita never
// sees the number); Remove detaches one. Every refusal is the server's.

import type { SupabaseClient } from "@supabase/supabase-js";
import { invokeEF } from "./_invoke";
import { say, sayMap } from "@/i18n/say";

export type SavedCard = {
  id: string;
  /** Stripe's brand key: visa, mastercard, amex, … */
  brand: string;
  last4: string;
  exp_month: number;
  exp_year: number;
  /** A Premier plan renews with it: Remove is refused. */
  in_use: boolean;
};

/** How many cards a guest may save: three since MESITA-4590 (one under
 *  MESITA-4168). The server's rule (consumer-card-add answers too_many);
 *  here it only hides Add. */
export const MAX_SAVED_CARDS = 3;

/** The guest's default way to pay (MESITA-4526; consumers.pay_method, MESITA-4502).
 *  Null: never chosen, which reads as the saved card. */
export type PayMethod = "card" | "apple_pay" | "google_pay";

export function payMethodOf(value: unknown): PayMethod | null {
  return value === "card" || value === "apple_pay" || value === "google_pay" ? value : null;
}

export async function apiListCards(
  client: SupabaseClient,
): Promise<{ cards: SavedCard[]; test_mode: boolean; pay_method: PayMethod | null; publishable_key: string | null }> {
  const r = await invokeEF<{ cards: SavedCard[]; test_mode: boolean; pay_method?: unknown; publishable_key?: unknown }>(
    client,
    "consumer-cards-list",
    {},
  );
  return {
    cards: Array.isArray(r.cards) ? r.cards : [],
    test_mode: r.test_mode === true,
    pay_method: payMethodOf(r.pay_method),
    publishable_key: typeof r.publishable_key === "string" && r.publishable_key ? r.publishable_key : null,
  };
}

/** Save the default way to pay (consumer-pay-method-set, MESITA-4502). */
export async function apiSetPayMethod(client: SupabaseClient, payMethod: PayMethod): Promise<void> {
  await invokeEF<{ pay_method: PayMethod }>(client, "consumer-pay-method-set", { pay_method: payMethod });
}

/** A SetupIntent for one new card (MESITA-4065): the sheet confirms it with
 *  Stripe's Payment Element. Refusals arrive as EFError with a code from
 *  CARD_REFUSAL (too_many, setup_failed, payments_unavailable, update_app). */
export async function apiStartCardSetup(
  client: SupabaseClient,
): Promise<{ client_secret: string; publishable_key: string; setup_intent_id: string; test_mode: boolean }> {
  return await invokeEF<{ client_secret: string; publishable_key: string; setup_intent_id: string; test_mode: boolean }>(
    client,
    "consumer-card-add",
    {},
  );
}

/** Whether a card is past its expiry month (MESITA-4065: never picked by
 *  default, never payable). */
export function isExpired(c: Pick<SavedCard, "exp_month" | "exp_year">, now: Date = new Date()): boolean {
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  return c.exp_year < y || (c.exp_year === y && c.exp_month < m);
}

export async function apiRemoveCard(client: SupabaseClient, paymentMethodId: string): Promise<void> {
  await invokeEF<Record<string, never>>(client, "consumer-card-remove", { payment_method_id: paymentMethodId });
}

const BRAND: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "American Express",
  discover: "Discover",
  diners: "Diners Club",
  jcb: "JCB",
  unionpay: "UnionPay",
  carnet: "Carnet",
};

export function brandLabel(brand: string): string {
  return BRAND[brand] ?? (brand ? brand.charAt(0).toUpperCase() + brand.slice(1) : "Card");
}

/** "08/29" */
export function expiryLabel(c: Pick<SavedCard, "exp_month" | "exp_year">): string {
  return `${String(c.exp_month).padStart(2, "0")}/${String(c.exp_year % 100).padStart(2, "0")}`;
}

/** A card refusal's sentence, by the EF's code, in the guest's language at
 *  the moment it is read (MESITA-5954). */
export const CARD_REFUSAL: Record<string, string> = sayMap("pay.cardRefusal", [
  "sign_in",
  "cards_failed",
  "not_found",
  "setup_failed",
  "payments_unavailable",
  "update_app",
  "remove_failed",
]);

// too_many names the limit from MAX_SAVED_CARDS, the server's rule, so the
// copy never carries a number of its own (MESITA-6044).
Object.defineProperty(CARD_REFUSAL, "too_many", {
  enumerable: true,
  get: () => say("pay.cardRefusal.too_many", { max: MAX_SAVED_CARDS }),
});
