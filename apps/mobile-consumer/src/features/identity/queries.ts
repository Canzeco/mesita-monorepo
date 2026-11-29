import { useMutation } from "@tanstack/react-query";

import { rereadMyProfile, setMyProfile, setSession, useSession } from "@/features/auth";
import { isOutcomeUnknown, reconcile } from "@/lib/reconcile";

import { saveInstagram, saveMyDetails } from "./api";
import { wasSaved, type Details } from "./model";

/** Saving my details. Sent once: if its answer is lost, the profile is
 *  re-read and the re-read is the answer. */
export function useSaveDetails() {
  const { guestId } = useSession();
  return useMutation({
    mutationFn: (details: Details) => saveDetails(guestId, details),
    onSuccess: () => setSession({ onboarded: true }),
  });
}

/** Sign-up's last step (MESITA-5222): the details, then the Instagram the
 *  guest typed, if any. The profile is set only after both, so the gate keeps
 *  the screen until then; a failed Instagram save leaves Skip. */
export function useFinishSignUp() {
  const { guestId } = useSession();
  return useMutation({
    mutationFn: ({ details, instagram }: { details: Details; instagram: { handle: string; show: boolean; usePhoto?: boolean } | null }) =>
      saveDetails(guestId, details, undefined, instagram ? () => saveInstagram(instagram.handle, instagram.show, instagram.usePhoto) : undefined),
    onSuccess: () => setSession({ onboarded: true }),
  });
}

export async function saveDetails(
  guestId: string | null,
  details: Details,
  wait?: (ms: number) => Promise<unknown>,
  after?: () => Promise<void>,
): Promise<void> {
  try {
    const saved = await saveMyDetails(details);
    if (after) {
      await after();
      setMyProfile(guestId ? await rereadMyProfile(guestId) : saved);
      return;
    }
    setMyProfile(saved);
  } catch (err) {
    if (!guestId || !isOutcomeUnknown(err)) throw err;
    const saved = await reconcile(async () => wasSaved(await rereadMyProfile(guestId), details), wait);
    if (!saved) throw err;
  }
}
