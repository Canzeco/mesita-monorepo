import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useSession } from "@/features/auth";
import { EdgeError, onRefusal } from "@/lib/edge";

import { getFramePlace, getIdentity, type BusinessIdentity } from "./api";
import { CAPABILITY_DEFAULTS, capabilitiesAt, type Capabilities } from "./menu";

export const businessKeys = {
  identity: (guestId: string | null) => ["business", "identity", guestId] as const,
  place: (guestId: string | null, placeId: string) => ["business", "place", guestId, placeId] as const,
};

/** Who the caller is to Business. `enabled` is false until the door says in. */
export function useBusinessIdentity(enabled = true) {
  const { guestId } = useSession();
  return useQuery({
    queryKey: businessKeys.identity(guestId),
    queryFn: ({ signal }) => getIdentity(signal),
    enabled: enabled && guestId !== null,
  });
}

/** Mesita's capabilities (MESITA-7700), as the server answered; the defaults
 *  until the identity is read, so nothing is hidden by a read that waits or
 *  fails. With a place, what that place has: a test place has Rewards early
 *  (MESITA-7708). */
export function useCapabilities(placeId: string | null = null): Capabilities {
  const data = useBusinessIdentity().data;
  return capabilitiesAt(data?.capabilities ?? CAPABILITY_DEFAULTS, data?.rewards_test_places ?? [], placeId);
}

/** A door said its product is off while this phone still draws it
 *  (MESITA-7724): the identity is read again, once for each capability, and
 *  the product goes. The website reads it on every page. */
export function useHearCapabilityOff(): void {
  const { guestId } = useSession();
  const client = useQueryClient();
  useEffect(() => {
    if (guestId === null) return;
    const asked = new Set<string>();
    return onRefusal((refusal) => {
      if (refusal.code !== "not_available" || asked.has(refusal.capability)) return;
      const key = businessKeys.identity(guestId);
      const on = () => {
        const now = client.getQueryData<BusinessIdentity>(key);
        // Off for Mesita, Rewards is still drawn at the test places (MESITA-7708).
        return now?.capabilities?.[refusal.capability] !== false || (refusal.capability === "rewards" && (now.rewards_test_places ?? []).length > 0);
      };
      if (!on()) return;
      asked.add(refusal.capability);
      // Known off now: once it is on again, the next refusal is heard again.
      void client.invalidateQueries({ queryKey: key }).then(() => {
        if (!on()) asked.delete(refusal.capability);
      });
    });
  }, [client, guestId]);
}

/** One place, as the frame reads it; null: no place chosen. */
export function useFramePlace(placeId: string | null) {
  const { guestId } = useSession();
  return useQuery({
    queryKey: businessKeys.place(guestId, placeId ?? ""),
    queryFn: ({ signal }) => getFramePlace(placeId ?? "", signal),
    enabled: guestId !== null && placeId !== null,
    // A stranger's 404 is the answer, not a hiccup.
    retry: (count, err) => !(err instanceof EdgeError && (err.status === 404 || err.status === 403)) && count < 2,
  });
}

export function isGoogleOnly(err: unknown): boolean {
  return err instanceof EdgeError && err.code === "google_only";
}

export function isNotYours(err: unknown): boolean {
  return err instanceof EdgeError && (err.status === 404 || err.status === 400);
}
