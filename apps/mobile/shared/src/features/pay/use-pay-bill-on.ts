import { useQuery } from "@tanstack/react-query";

import { useCapabilities } from "@/features/auth";

import { readPayBillOn } from "./api";

/** Pay Bill is on at this place; false until the answer says so. */
export function usePayBillOn(placeId: string): boolean {
  // MESITA-7700: Payments off, no place takes a bill.
  const on = useCapabilities().payments;
  const query = useQuery({
    queryKey: ["pay-bill-on", placeId],
    enabled: on && placeId.length > 0,
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) => readPayBillOn(placeId, signal),
  });
  return on && query.data === true;
}
