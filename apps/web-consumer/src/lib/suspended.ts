// A SUSPENDED ACCOUNT (MESITA-4899): any call answered `suspended` puts the one
// screen up. A plain store, so invokeEF can say it without React.

let suspended = false;
// The call the server refused, and when: only a later normal answer from that
// same call lifts the screen (other EFs answer a suspended account too).
let refusedFn: string | null = null;
let notedAt = 0;
const listeners = new Set<() => void>();

export function noteSuspended(fn?: string): void {
  refusedFn = fn ?? null;
  notedAt = Date.now();
  if (suspended) return;
  suspended = true;
  listeners.forEach((l) => l());
}
/** The screen goes away: the account signed out or changed (no argument), or
 *  the call the server refused (`fn`), started after that refusal, was
 *  answered normally (invokeEF). */
export function clearSuspended(fn?: string, startedAt?: number): void {
  if (!suspended) return;
  if (fn !== undefined && (fn !== refusedFn || (startedAt ?? 0) <= notedAt)) return;
  suspended = false;
  listeners.forEach((l) => l());
}
export const readSuspended = () => suspended;
export function onSuspended(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
