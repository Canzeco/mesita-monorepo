import { useRouter, type Href } from "expo-router";

import type { SignIntent } from "@/generated/shared/lib/anonymous-gate";
import { openSignGate } from "@/lib/sign-gate";

import { gateOf, type Gate } from "./model";
import { useMyProfile } from "./queries";
import { useSession } from "./store";

/** The values the layouts guard with. `member`: an account past onboarding.
 *  An account mid-onboarding is `signedIn` but browses as anonymous, as on
 *  the web (MESITA-5522, MESITA-4246). */
export function useGate(): { gate: Gate; member: boolean; signedIn: boolean } {
  const session = useSession();
  const profile = useMyProfile().data;
  const gate = gateOf(session, profile);
  const signedIn = session.guestId !== null;
  return { gate, member: signedIn && gate !== "onboarding", signedIn };
}

/** Where "Sign in" goes: the phone, or onboarding for an account that has
 *  one but has not finished it (the web's Sign does both). */
export function useSignInHref(): "/sign-in" | "/onboarding" {
  const { member, signedIn } = useGate();
  return signedIn && !member ? "/onboarding" : "/sign-in";
}

/** True when the guest has an account. Without one it asks first (the
 *  "Sign in to …" card, MESITA-5511), and sign-in comes back to `path`
 *  and finishes `intent`. */
export function useRequireAccount(): (path: string, intent?: SignIntent | null) => boolean {
  const { member } = useGate();
  return (path, intent = null) => {
    if (member) return true;
    openSignGate(path, intent);
    return false;
  };
}

/** Opens a members' screen (Reserve, Offers, a person, Add a place): a guest
 *  without an account is asked first, as on the web (MESITA-4246). */
export function useMemberPush(): (path: string) => void {
  const requireAccount = useRequireAccount();
  const router = useRouter();
  return (path) => {
    if (requireAccount(path)) router.push(path as Href);
  };
}
