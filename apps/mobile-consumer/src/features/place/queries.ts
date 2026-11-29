import { useQuery } from "@tanstack/react-query";

import { useSession } from "@/features/auth";

import { getPlaceCreatePricing } from "./api";

/** True while adding a new place is paid, so Add opens mesita.ai (MESITA-5180).
 *  Unknown (a guest, loading, or a failed read) is false: today's Add, and a
 *  402 from the create still lands on mesita.ai. */
export function useAddOnWeb(): boolean {
  const member = useSession().guestId !== null;
  const pricing = useQuery({
    queryKey: ["place-create-pricing"],
    enabled: member,
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) => getPlaceCreatePricing(signal),
  });
  return member && pricing.data?.paid === true;
}
