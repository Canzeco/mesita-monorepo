import { useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { z } from "zod";

import { useSession } from "@/features/auth";
import { moneyLabel } from "@/generated/shared/lib/money";
import { callEdge } from "@/lib/edge";

// THE GUEST'S CREDIT ON THE CARD (MESITA-5136), the web's place-balance.tsx:
// what the signed-in guest can spend at a place now, the Wallet's
// `spendable_cents`, at the photo's top-right. One consumer-web-get-wallet
// read per screen, its cards take the label as a prop; signed out or
// $0 shows nothing.

const walletSchema = z.object({
  balances: z
    .array(
      z.object({
        place_id: z.string().catch(""),
        currency: z.string().catch("mxn"),
        spendable_cents: z.number().catch(0),
      }),
    )
    .catch([]),
});

/** placeId → "$250.00MX" for every place with spendable credit. */
function labels(wallet: z.infer<typeof walletSchema>): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of wallet.balances) {
    if (b.place_id && b.spendable_cents > 0) out.set(b.place_id, moneyLabel(b.spendable_cents, b.currency));
  }
  return out;
}

/** A lookup: placeId → its credit label, or null (signed out, none, loading).
 *  Called once by a screen; its cards take the label as a prop. */
export function usePlaceBalances(): (placeId: string) => string | null {
  const guestId = useSession().guestId;
  const query = useQuery({
    queryKey: ["discovery", "balances", guestId] as const,
    enabled: guestId !== null,
    staleTime: 60_000,
    queryFn: ({ signal }) => callEdge("consumer-web-get-wallet", {}, walletSchema, { signal }),
    select: labels,
  });
  const map = guestId !== null ? query.data : undefined;
  // Stable while the read is: the Home list re-renders its rows only on a new answer.
  return useCallback((placeId: string) => map?.get(placeId) ?? null, [map]);
}
