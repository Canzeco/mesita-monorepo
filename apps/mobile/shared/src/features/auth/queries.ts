import { useQuery } from "@tanstack/react-query";

import { queryClient } from "@/lib/query";

import { getMyProfile } from "./api";
import type { Profile } from "./model";
import { useSession } from "./store";

const profileKeys = {
  mine: (guestId: string | null) => ["profile", "mine", guestId] as const,
};

const read = ({ signal }: { signal?: AbortSignal }) => getMyProfile(signal);

const mine = (guestId: string | null) => ({
  queryKey: profileKeys.mine(guestId),
  queryFn: read,
  enabled: guestId !== null,
  meta: { persist: true },
});

export function useMyProfile() {
  const { guestId } = useSession();
  return useQuery(mine(guestId));
}

/** Read my profile again now, past any cached one. */
export function rereadMyProfile(guestId: string): Promise<Profile> {
  return queryClient.fetchQuery({
    queryKey: profileKeys.mine(guestId),
    queryFn: read,
    staleTime: 0,
    meta: { persist: true },
  });
}

/** A write's answer has no flags (MESITA-5827): the ones last read stay. Nor
 *  does it always say the Instagram photo's state (MESITA-5987): a save that
 *  answers none keeps the one last read. */
export function setMyProfile(profile: Profile): void {
  queryClient.setQueryData<Profile>(profileKeys.mine(profile.id), (before) => ({
    ...profile,
    instagramPhotoState: profile.instagramPhotoState ?? before?.instagramPhotoState ?? null,
    guestLanguage: profile.guestLanguage ?? before?.guestLanguage,
    realtime: profile.realtime ?? before?.realtime,
  }));
}

/** Changes a few fields of the cached profile as it is now, keeping the rest. */
export function patchMyProfile(guestId: string, patch: Partial<Profile>): void {
  queryClient.setQueryData<Profile>(profileKeys.mine(guestId), (before) =>
    before ? { ...before, ...patch } : before,
  );
}
