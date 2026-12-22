import { useSyncExternalStore } from "react";

import { SIGNED_OUT, type Session } from "./model";

let session: Session = SIGNED_OUT;
const listeners = new Set<() => void>();

export const getSession = () => session;

export function setSession(patch: Partial<Session>): void {
  session = { ...session, ...patch };
  listeners.forEach((listen) => listen());
}

/** Hears every change of the session, outside a component. */
export function onSession(listen: () => void): () => void {
  listeners.add(listen);
  return () => void listeners.delete(listen);
}

export function useSession(): Session {
  return useSyncExternalStore(onSession, getSession, getSession);
}
