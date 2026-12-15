import { gateOf, type Gate } from "./model";
import { useMyProfile } from "./queries";
import { useSession } from "./store";

/** The values the layouts guard with. `member`: an account past onboarding.
 *  An account mid-onboarding is `signedIn` and sees only onboarding
 *  (MESITA-6842). */
export function useGate(): { gate: Gate; member: boolean; signedIn: boolean } {
  const session = useSession();
  const profile = useMyProfile().data;
  const gate = gateOf(session, profile);
  const signedIn = session.guestId !== null;
  return { gate, member: signedIn && gate !== "onboarding", signedIn };
}
