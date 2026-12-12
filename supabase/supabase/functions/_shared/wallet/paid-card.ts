// The card a charge was paid with (MESITA-6798): read from the charge, stored
// on its rows by stripe-fee.ts, told to the guest's tickets. Pure.

export type PaidCard = { brand: string; last4: string };

/** What paid, as a ticket reads it: the card, and the phone wallet it was
 *  used through. A wallet with no card recorded yet still says which. */
export type PaidWith = { brand: string | null; last4: string | null; wallet: "apple_pay" | "google_pay" | null };

/** The card on a Stripe charge's payment_method_details; null when it was
 *  not a card or Stripe named none. The shapes are the columns' CHECK. */
export function cardOfCharge(charge: Record<string, unknown>): PaidCard | null {
  const card = (charge.payment_method_details as Record<string, unknown> | null | undefined)?.card as Record<string, unknown> | null | undefined;
  const brand = card?.brand;
  const last4 = card?.last4;
  if (typeof brand !== "string" || !/^[a-z_]{2,32}$/.test(brand)) return null;
  if (typeof last4 !== "string" || !/^[0-9]{4}$/.test(last4)) return null;
  return { brand, last4 };
}

/** A purchase's or a bill payment's stored columns, as the guest's read sends
 *  them; null when nothing is recorded, and the ticket then says nothing. */
export function paidWith(row: { card_brand?: string | null; card_last4?: string | null; pay_with?: string | null }): PaidWith | null {
  const wallet = row.pay_with === "apple_pay" || row.pay_with === "google_pay" ? row.pay_with : null;
  const card = row.card_brand && row.card_last4 ? { brand: row.card_brand, last4: row.card_last4 } : null;
  if (!card && !wallet) return null;
  return { brand: card?.brand ?? null, last4: card?.last4 ?? null, wallet };
}
