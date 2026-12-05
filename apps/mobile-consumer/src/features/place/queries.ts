import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";

import { useGate } from "@/features/auth";
import { anonymousSessionId } from "@/lib/sign-gate";

import { getPlaceCreatePricing, recordView } from "./api";

/** Counts this open of the place, once per mount, and again as a member after sign-in (MESITA-5525). It waits for
 *  the gate to settle so a member's view is never sent as a visitor's. A
 *  failure is silent: a lost view never breaks the screen. */
export function useRecordView(placeId: string): void {
  const { gate, member } = useGate();
  const settled = gate !== "starting";
  useEffect(() => {
    if (!settled || !placeId) return;
    recordView(placeId, member ? null : anonymousSessionId()).catch(() => undefined);
  }, [placeId, settled, member]);
}

/** True while adding a new place is paid (MESITA-5180), so Add is not
 *  available in the app (MESITA-5885). Unknown (a guest, loading, or a failed
 *  read) is false: today's Add, and a 402 from the create still ends it. */
export function useAddPaid(): boolean {
  const member = useGate().member;
  const pricing = useQuery({
    queryKey: ["place-create-pricing"],
    enabled: member,
    staleTime: 5 * 60_000,
    queryFn: ({ signal }) => getPlaceCreatePricing(signal),
  });
  return member && pricing.data?.paid === true;
}
