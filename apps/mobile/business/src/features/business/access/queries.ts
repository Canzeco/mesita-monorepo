import { useQuery } from "@tanstack/react-query";

import { useSession } from "@/features/auth";
import { EdgeError } from "@/lib/edge";

import { getFramePlace, getIdentity } from "./api";
import { CAPABILITY_DEFAULTS, type Capabilities } from "./menu";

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
 *  until the identity is read, so nothing is hidden by a read that waits or fails. */
export function useCapabilities(): Capabilities {
  return useBusinessIdentity().data?.capabilities ?? CAPABILITY_DEFAULTS;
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
