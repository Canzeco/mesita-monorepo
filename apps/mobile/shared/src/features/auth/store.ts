import { useSyncExternalStore } from "react";

import { SIGNED_OUT, type Session } from "./model";

let session: Session = SIGNED_OUT;
const listeners = new Set<() => void>();

export const getSession = () => session;

export function setSession(patch: Partial<Session>): void {
  session = { ...session, ...patch };
  listeners.forEach((listen) => listen());
}

function subscribe(listen: () => void) {
  listeners.add(listen);
  return () => void listeners.delete(listen);
}

export function useSession(): Session {
  return useSyncExternalStore(subscribe, getSession, getSession);
}

const leavers = new Set<() => void>();

/** Called when the guest leaves (a sign-out, a dead session, a deleted
 *  account): a feature drops what it kept in memory for that guest
 *  (MESITA-7728: the buy screen's held attempts). Features sit above auth, so
 *  they listen here; auth never imports them. */
export function onLeave(run: () => void): () => void {
  leavers.add(run);
  return () => void leavers.delete(run);
}

/** The session's one way out says the guest left. A listener that throws
 *  never stops the sign-out. */
export function tellLeft(): void {
  leavers.forEach((run) => {
    try {
      run();
    } catch {
      // The guest still leaves.
    }
  });
}
