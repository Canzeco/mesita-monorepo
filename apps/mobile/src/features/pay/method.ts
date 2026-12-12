import { defaultCardId } from "./last-card";

// THE DEFAULT WAY TO PAY (MESITA-6289, the web's lib/pay-wallet defaultMethod,
// MESITA-4526). One answer for Pay's Payment Method card, Me › Method and the
// buy screen:
//
//   stored apple_pay / google_pay, and this phone has that wallet -> the wallet
//   stored card, a wallet this phone lacks, or never chosen        -> the default card
//   no usable card                                                 -> null ("Add payment method")
//
// The default card is the one a purchase charges: this phone's last pick if
// it is still saved and not expired, else the first usable one.

export type MethodCard = { id: string; brand: string; last4: string };

export type DefaultMethod = { kind: "card"; card: MethodCard } | { kind: "apple_pay" } | { kind: "google_pay" } | null;

/** The phone's own wallet, when it is ready to pay: Apple Pay on an iPhone
 *  whose build carries the merchant id, Google Pay on Android. */
export function phoneHasWallet(o: { os: string; appleMerchantId: string | null; deviceReady: boolean }): "apple_pay" | "google_pay" | null {
  if (!o.deviceReady) return null;
  if (o.os === "ios") return o.appleMerchantId ? "apple_pay" : null;
  return o.os === "android" ? "google_pay" : null;
}

export function defaultMethod(o: {
  /** consumers.pay_method as the server sent it; anything else reads as never chosen. */
  stored: unknown;
  /** The saved cards that are not expired, in the server's order. */
  cards: MethodCard[];
  /** This phone's last picked card id. */
  remembered: string | null;
  /** The wallet this phone can pay with, or none. */
  wallet: "apple_pay" | "google_pay" | null;
}): DefaultMethod {
  if ((o.stored === "apple_pay" || o.stored === "google_pay") && o.stored === o.wallet) return { kind: o.stored };
  const id = defaultCardId(o.cards, o.remembered);
  const card = o.cards.find((c) => c.id === id);
  return card ? { kind: "card", card } : null;
}

const BRANDS: Record<string, string> = { visa: "Visa", mastercard: "Mastercard", amex: "Amex", discover: "Discover", diners: "Diners", jcb: "JCB", unionpay: "UnionPay" };

/** "Visa •••• 4242": the card as Me › Method names it. */
export function cardTitle(card: Pick<MethodCard, "brand" | "last4">): string {
  const brand = BRANDS[card.brand.toLowerCase()] ?? "Card";
  return card.last4 ? `${brand} •••• ${card.last4}` : brand;
}

/** "Visa •• 4242": the card on Pay's Method tile and a bid (MESITA-6779). */
export function cardDots(card: Pick<MethodCard, "brand" | "last4">): string {
  const brand = BRANDS[card.brand.toLowerCase()] ?? "Card";
  return card.last4 ? `${brand} •• ${card.last4}` : brand;
}

/** "Visa ·· 4242" or "Apple Pay": what paid a ticket (MESITA-6798). Null when
 *  the server named neither: the ticket then says nothing of the card. */
export function paidWithLabel(p: { brand?: string | null; last4?: string | null; wallet?: string | null } | null | undefined): string | null {
  if (p?.wallet === "apple_pay") return "Apple Pay";
  if (p?.wallet === "google_pay") return "Google Pay";
  return p?.brand && p.last4 ? cardShort({ brand: p.brand, last4: p.last4 }) : null;
}

/** "Visa ·· 4242": the card on a Pay button (MESITA-6656). */
export function cardShort(card: Pick<MethodCard, "brand" | "last4">): string {
  const brand = BRANDS[card.brand.toLowerCase()] ?? "Card";
  return card.last4 ? `${brand} ·· ${card.last4}` : brand;
}
