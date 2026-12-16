// How a saved card, or what paid, is named.

export type MethodCard = { id: string; brand: string; last4: string };

const BRANDS: Record<string, string> = { visa: "Visa", mastercard: "Mastercard", amex: "Amex", discover: "Discover", diners: "Diners", jcb: "JCB", unionpay: "UnionPay" };

/** "Visa •••• 4242": the card as Me › Method names it. */
export function cardTitle(card: Pick<MethodCard, "brand" | "last4">): string {
  const brand = BRANDS[card.brand.toLowerCase()] ?? "Card";
  return card.last4 ? `${brand} •••• ${card.last4}` : brand;
}

/** "Visa •• 4242": the card everywhere but Me › Method (MESITA-6779). */
export function cardDots(card: Pick<MethodCard, "brand" | "last4">): string {
  const brand = BRANDS[card.brand.toLowerCase()] ?? "Card";
  return card.last4 ? `${brand} •• ${card.last4}` : brand;
}

/** "Visa •• 4242" or "Apple Pay": what paid a ticket (MESITA-6798). Null when
 *  the server named neither: the ticket then says nothing of the card. */
export function paidWithLabel(p: { brand?: string | null; last4?: string | null; wallet?: string | null } | null | undefined): string | null {
  if (p?.wallet === "apple_pay") return "Apple Pay";
  if (p?.wallet === "google_pay") return "Google Pay";
  return p?.brand && p.last4 ? cardDots({ brand: p.brand, last4: p.last4 }) : null;
}
