import type { Gate } from "./model";
import { isAppPath } from "./routes";

// The place to return to after sign-in: one value in memory, owned here. It
// survives the code and onboarding and is used once.

let target: string | null = null;
let settled = false;
let member = false;

/** Keep a path with its params. A guest already signed in needs no return. */
export function rememberTarget(path: string): void {
  if (settled && member) return;
  if (isAppPath(path) && !path.startsWith("/sign-in")) target = path;
}

/** The stored session has been read. Until then a link is kept, so a member
 *  opening one on a slow start is not stranded at sign-in. */
export function settleTarget(isMember: boolean): void {
  // A member's link is opened by the router itself: its guards now pass.
  if (!settled && isMember) target = null;
  settled = true;
  member = isMember;
}

/** The account's membership changed after the session settled: an account
 *  mid-onboarding still keeps a return (MESITA-5522). */
export function noteMember(isMember: boolean): void {
  if (settled) member = isMember;
}

/** A Business page: it needs an account, not a finished guest profile (docs/mobile-app/business-side.md). */
export function isBusinessPath(path: string | null): boolean {
  return path !== null && /^\/business(\/|\?|$)/.test(path);
}

/** The target, once, when the gate is open and the guest is a member; a
 *  Business target also for an account still owing onboarding. */
export function takeTarget(gate: Gate, isMember: boolean): string | null {
  if (!settled) return null;
  const open = gate === "open" && isMember;
  if (!open && !(gate === "onboarding" && isBusinessPath(target))) return null;
  const path = target;
  target = null;
  return path;
}

/** The target as it stands, without using it: sign-in reads it for its
 *  headline (a gift or a Pay link). */
export function peekTarget(): string | null {
  return target;
}

export function forgetTarget(): void {
  target = null;
}
