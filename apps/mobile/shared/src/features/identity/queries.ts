import { useMutation } from "@tanstack/react-query";

import { rereadMyProfile, setMyProfile, setSession, useSession, type Profile } from "@/features/auth";
import { isOutcomeUnknown, reconcile } from "@/lib/reconcile";

import { saveMyDetails } from "./api";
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

export async function saveDetails(
  guestId: string | null,
  details: Details,
  wait?: (ms: number) => Promise<unknown>,
): Promise<void> {
  const saved = await storeDetails(guestId, details, wait);
  if (saved) setMyProfile(saved);
}

// CREATE ACCOUNT (MESITA-5299): the last onboarding step, and the only write.
// The details, re-read if the answer is lost; then the finished profile is
// cached and the gate lets the guest in (auth/model.ts).

/** The details, saved or proved saved by a re-read. Caches nothing. */
async function storeDetails(
  guestId: string | null,
  details: Details,
  wait?: (ms: number) => Promise<unknown>,
): Promise<Profile | null> {
  try {
    return await saveMyDetails(details);
  } catch (err) {
    if (!guestId || !isOutcomeUnknown(err)) throw err;
    const saved = await reconcile(async () => wasSaved(await rereadMyProfile(guestId), details), wait);
    if (!saved) throw err;
    return null;
  }
}

/** Cache the finished profile and let the gate move on. */
async function settleSignUp(guestId: string | null, saved: Profile | null): Promise<void> {
  const profile = guestId ? await rereadMyProfile(guestId) : saved;
  if (profile) setMyProfile(profile);
  setSession({ onboarded: true });
}

export async function createAccount(
  guestId: string | null,
  details: Details,
  wait?: (ms: number) => Promise<unknown>,
): Promise<void> {
  await settleSignUp(guestId, await storeDetails(guestId, details, wait));
}

export function useCreateAccount() {
  const { guestId } = useSession();
  return useMutation({ mutationFn: (details: Details) => createAccount(guestId, details) });
}
