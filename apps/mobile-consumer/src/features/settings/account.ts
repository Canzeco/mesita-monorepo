import { z } from "zod";

import { DEFAULT_CURRENCY } from "@/generated/shared/lib/money";
import { callEdge } from "@/lib/edge";

const cents = z.coerce.number().catch(0);

/** Credit held in one currency, in cents. */
export type HeldCredit = { currency: string; cents: number };

/** Credits the guest still holds, from the pay list, one total per currency:
 *  pesos and dollars are never added together. A place without a currency
 *  counts in the guest-facing default. Empty when nothing is held. */
export async function creditsHeld(signal?: AbortSignal): Promise<HeldCredit[]> {
  const answer = await callEdge(
    "consumer-pay-places-list",
    {},
    z.object({
      places: z
        .array(z.object({ currency: z.string().nullish().catch(null), available_cents: cents, pending_cents: cents }))
        .catch([]),
    }),
    { signal },
  );
  const totals = new Map<string, number>();
  for (const place of answer.places) {
    const currency = (place.currency || DEFAULT_CURRENCY).toUpperCase();
    totals.set(currency, (totals.get(currency) ?? 0) + place.available_cents + place.pending_cents);
  }
  return [...totals]
    .filter(([, held]) => held > 0)
    .map(([currency, held]) => ({ currency, cents: held }));
}

export async function deleteAccount(): Promise<void> {
  await callEdge("consumer-account-delete", {}, z.object({}), { mutation: true });
}
