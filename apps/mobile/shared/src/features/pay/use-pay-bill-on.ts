import { useQuery } from "@tanstack/react-query";

import { readPayBillOn } from "./api";

/** Pay Bill is on at this place; false until the answer says so. */
export function usePayBillOn(placeId: string): boolean {
  const query = useQuery({
    queryKey: ["pay-bill-on", placeId],
    enabled: placeId.length > 0,
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) => readPayBillOn(placeId, signal),
  });
  return query.data === true;
}
