import { useRouter, type Href } from "expo-router";

import type { SignIntent } from "@/generated/shared/lib/anonymous-gate";
import { openSignGate } from "@/lib/sign-gate";

import { gateOf, type Gate } from "./model";
import { useMyProfile } from "./queries";
import { useSession } from "./store";

/** The two values both layouts guard with. */
export function useGate(): { gate: Gate; member: boolean } {
  const session = useSession();
  const profile = useMyProfile().data;
  return { gate: gateOf(session, profile), member: session.guestId !== null };
}

/** True when the guest has an account. Without one it asks first (the
 *  "Sign in to …" card, MESITA-5511), and sign-in comes back to `path`
 *  and finishes `intent`. */
export function useRequireAccount(): (path: string, intent?: SignIntent | null) => boolean {
  const { guestId } = useSession();
  return (path, intent = null) => {
    if (guestId !== null) return true;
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
