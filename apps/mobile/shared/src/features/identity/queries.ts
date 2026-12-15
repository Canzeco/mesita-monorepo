import { useMutation } from "@tanstack/react-query";

import { rereadMyProfile, setMyProfile, setSession, useSession, type Profile } from "@/features/auth";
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

export async function saveDetails(
  guestId: string | null,
  details: Details,
  wait?: (ms: number) => Promise<unknown>,
): Promise<void> {
  try {
    setMyProfile(await saveMyDetails(details));
  } catch (err) {
    if (!guestId || !isOutcomeUnknown(err)) throw err;
    const saved = await reconcile(async () => wasSaved(await rereadMyProfile(guestId), details), wait);
    if (!saved) throw err;
  }
}

// CREATE ACCOUNT (MESITA-5299): the last of the four onboarding steps, and
// the only write. The details first (re-read if the answer is lost), then the
// handle, each with its own error: a failed handle never reads as a saved
// one. Nothing is cached and the session is not marked onboarded until the
// handle is saved or skipped — the gate releases the screen as soon as a
// complete profile is cached (auth/model.ts), so caching early would leave
// the guest without the "Try again / Skip" choice.

export type InstagramChoice = { handle: string; show: boolean };

/** The details saved, but the handle did not. The account exists. */
export class InstagramNotSaved extends Error {
  constructor(readonly reason: unknown) {
    // No reason of its own: the screen says the catalog's line (MESITA-5833).
    super(reason instanceof Error ? reason.message : "");
  }
}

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
export async function settleSignUp(guestId: string | null, saved: Profile | null): Promise<void> {
  const profile = guestId ? await rereadMyProfile(guestId) : saved;
  if (profile) setMyProfile(profile);
  setSession({ onboarded: true });
}

/** The handle alone (no photo yes: that stays in Me › Instagram, MESITA-5233). */
async function storeInstagram(instagram: InstagramChoice): Promise<void> {
  try {
    await saveInstagram(instagram.handle, instagram.show);
  } catch (err) {
    throw new InstagramNotSaved(err);
  }
}

export async function createAccount(
  guestId: string | null,
  details: Details,
  instagram: InstagramChoice | null,
  wait?: (ms: number) => Promise<unknown>,
): Promise<void> {
  const saved = await storeDetails(guestId, details, wait);
  if (instagram) await storeInstagram(instagram);
  await settleSignUp(guestId, saved);
}

/** After the handle failed: try it again, or skip it (null). */
export async function finishWithInstagram(guestId: string | null, instagram: InstagramChoice | null): Promise<void> {
  if (instagram) await storeInstagram(instagram);
  await settleSignUp(guestId, null);
}

export function useCreateAccount() {
  const { guestId } = useSession();
  const create = useMutation({
    mutationFn: ({ details, instagram }: { details: Details; instagram: InstagramChoice | null }) =>
      createAccount(guestId, details, instagram),
  });
  const finish = useMutation({
    mutationFn: (instagram: InstagramChoice | null) => finishWithInstagram(guestId, instagram),
  });
  return { create, finish };
}
